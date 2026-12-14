const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname,'..');
const read = f=>fs.readFileSync(path.join(root,f),'utf8');
const {google,facebook}=require('../data/profile-ratings.json');
const {reviews} = JSON.parse(read('data/google-reviews.json'));
const clean = s=>s.replace(/<[^>]*>/g,' ').replace(/&amp;/g,'&').replace(/&quot;/g,'"').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&ldquo;|&rdquo;/g,'').replace(/\s+/g,' ').trim();

test('the Google snapshot contains 24 unique five-star ratings and 23 written reviews',()=>{
  assert.equal(reviews.length,24);
  assert.equal(new Set(reviews.map(r=>r.source)).size,24);
  assert.equal(reviews.filter(r=>r.text).length,23);
  assert.ok(reviews.every(r=>r.rating===5));
  assert.ok(reviews.every(r=>r.source.startsWith('https://www.google.com/maps/reviews/')));
});

test('home and about pages show each saved written Google review once',()=>{
  for(const file of ['index.html','about.html']){
    const html=read(file);
    const cards=[...html.matchAll(/<div class="review-card">[\s\S]*?(?=<div class="review-card">|<\/section>)/g)].map(m=>m[0]);
    assert.equal(cards.length,23,file);
    for(const review of reviews.filter(r=>r.text)){
      const matches=cards.filter(c=>c.includes(`>${review.name}</div>`));
      assert.equal(matches.length,1,`${file}: ${review.name}`);
      assert.equal(clean(matches[0].match(/<p\b[^>]*>([\s\S]*?)<\/p>/)[1]),clean(review.text),`${file}: displayed text for ${review.name}`);
      assert.ok(matches[0].includes(review.source.replace(/&/g,'&amp;')),`${file}: source attribution`);
    }
    assert.match(html,/Steve Christensen/);
    assert.ok(html.includes(`Google rating of ${google.rating.toFixed(1)} out of 5 from ${google.count} reviews`));
  }
});

test('review totals are current and structured reviews match visible content',()=>{
  for(const file of fs.readdirSync(root).filter(f=>f.endsWith('.html')&&!f.includes('TEMPLATE'))){
    const html=read(file);
    const body=clean(html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,''));
    for(const m of html.matchAll(/<script\b[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/gi)){
      const j=JSON.parse(m[1]);
      if(j.aggregateRating) assert.equal(j.aggregateRating.reviewCount,String(google.count),file);
      for(const r of j.review||[]){
        const source=reviews.find(x=>x.name===r.author.name);
        assert.ok(source,`${file}: known reviewer`);
        assert.ok(body.includes(source.name),`${file}: visible attribution`);
        if(source.text){assert.equal(r.reviewBody,source.text);assert.ok(body.includes(clean(source.text)),`${file}: visible review text`);}
        else assert.equal(r.reviewBody,undefined);
      }
    }
  }
});

test('homepage badges match the verified profiles',()=>{
  const [intro,bar]=read('index.html').split('<div class="trust-bar">');
  assert.doesNotMatch(intro,/id="(?:google|facebook)-score"/);
  const badges=bar.split('<div class="trust-reviews">')[1].split('</div>')[0];
  assert.ok(badges.includes(`${google.rating.toFixed(1)} · ${google.count} reviews`));
  assert.ok(badges.includes(`${facebook.recommendPercent}% recommend`));
  assert.ok(badges.includes('https://maps.app.goo.gl/j8yyPgyXGEr4BVeG6'));
  assert.ok(badges.includes('https://www.facebook.com/showmeepoxy'));
});
