"""Check deployed canonical URLs before notifying IndexNow. Use --submit only for changed URLs."""
import argparse
import concurrent.futures
import json
import re
import urllib.request
import urllib.parse
import xml.etree.ElementTree as ET
from pathlib import Path
from html.parser import HTMLParser

ROOT = Path(__file__).resolve().parents[1]
BASE = 'https://showmeepoxy.com/'
KEY = '124bc854a11cd0d95ec241b53a4f0345'
KEY_URL = BASE + KEY + '.txt'

class Metadata(HTMLParser):
    def __init__(self):
        super().__init__()
        self.canonical = []
        self.description = []
        self.blocked = False

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag == 'link' and a.get('rel') == 'canonical':
            self.canonical.append(a.get('href'))
        if tag == 'meta' and a.get('name') == 'description':
            self.description.append(a.get('content'))
        if tag == 'meta' and a.get('name') == 'robots' and 'noindex' in a.get('content', '').lower():
            self.blocked = True

def fetch(url):
    with urllib.request.urlopen(url, timeout=25) as r:
        if r.status != 200 or r.url != url or 'noindex' in r.headers.get('X-Robots-Tag','').lower():
            raise ValueError('Unexpected response for ' + url)
        return r.read().decode('utf-8')

def sitemap(text):
    return {n.findtext('{*}loc'): n.findtext('{*}lastmod') for n in ET.fromstring(text)}

def verify(pair):
    url, day = pair
    if not url.startswith(BASE):
        raise ValueError(url)
    text = fetch(url)
    meta = Metadata()
    meta.feed(text)
    if meta.blocked or meta.canonical != [url] or len(meta.description) != 1 or not 0 < len(meta.description[0]) <= 160:
        raise ValueError('Check metadata for ' + url)
    nodes = [json.loads(j) for j in re.findall(r'<script[^>]*type="application/ld\+json"[^>]*>(.*?)</script>', text, re.S)]
    if [j.get('dateModified') for j in nodes if j.get('@id') == url+'#webpage'] != [day]:
        raise ValueError('Check date for ' + url)
    if any(j.get('@type') == 'LocalBusiness' and not j.get('address') for j in nodes):
        raise ValueError('Missing address on ' + url)

if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('urls', nargs='*', help='Canonical URLs, defaults to the deployed sitemap')
    parser.add_argument('--submit', action='store_true')
    args = parser.parse_args()
    if fetch(KEY_URL).strip() != KEY:
        raise ValueError('IndexNow ownership file does not match')
    pages = sitemap(fetch(BASE+'sitemap.xml'))
    if pages != sitemap((ROOT/'sitemap.xml').read_text(encoding='utf8')):
        raise ValueError('Production sitemap differs from checkout')
    selected = {url: pages[url] for url in args.urls} if args.urls else pages
    with concurrent.futures.ThreadPoolExecutor(6) as pool:
        list(pool.map(verify, selected.items()))
    print('Verified ownership and',len(selected),'live URLs')
    if args.submit:
        payload = dict(host=urllib.parse.urlsplit(BASE).hostname,key=KEY,keyLocation=KEY_URL,urlList=list(selected))
        request = urllib.request.Request('https://api.indexnow.org/indexnow',json.dumps(payload).encode(),{'Content-Type':'application/json; charset=utf-8'})
        with urllib.request.urlopen(request, timeout=40) as response:
            print('IndexNow',response.status,response.reason,response.read().decode()[:300])
