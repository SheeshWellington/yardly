const axios = require('./node_modules/axios').default;
const cheerio = require('./node_modules/cheerio');
const https = require('https');
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';

async function probeYSS() {
  const r = await axios.get('https://www.yardsalesearch.com/garage-sales.html?zip=60604&r=25', {
    headers: { 'User-Agent': UA, 'Accept': 'text/html' }, timeout: 12000,
  });
  const $ = cheerio.load(r.data);
  console.log('\n=== YardSaleSearch structure ===');
  // Look at first 3 events in detail
  $('.event').slice(0,3).each((i, el) => {
    console.log('--- event', i, '---');
    console.log($(el).html().substring(0, 800).replace(/[\n\r\t]+/g,' '));
  });
  // Also check eventList
  console.log('\neventList data attrs:', $('.eventList').first().attr('data-meta') || $('.eventList').first().attr('data-lat') || 'none');
  console.log('eventList html:', $('.eventList').first().html().substring(0,200).replace(/[\n\r\t]+/g,' '));
}

async function probeHiBid() {
  const r = await axios.get('https://hibid.com/auctions?lat=41.8781&lng=-87.6298&radius=25', {
    headers: { 'User-Agent': UA, 'Accept': 'text/html' }, timeout: 15000,
  });
  const $ = cheerio.load(r.data);
  console.log('\n=== HiBid structure ===');
  // Check for __NEXT_DATA__ or embedded JSON
  const nd = r.data.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
  if (nd) { 
    const d = JSON.parse(nd[1]);
    console.log('NEXT_DATA keys:', Object.keys(d.props?.pageProps||{}));
    const auctions = d.props?.pageProps?.auctions || d.props?.pageProps?.listings || d.props?.pageProps?.items;
    console.log('Auction count:', Array.isArray(auctions) ? auctions.length : 'not found');
    if (Array.isArray(auctions) && auctions[0]) console.log('First auction:', JSON.stringify(auctions[0]).substring(0,600));
  } else {
    console.log('No __NEXT_DATA__');
    // Look for embedded window vars
    const windowMatches = r.data.match(/window\.\w+\s*=\s*[\[{]/g);
    console.log('window vars:', windowMatches);
    // Inspect .card elements
    $('.card').slice(0,2).each((i,el) => console.log('card'+i+':', $(el).html().substring(0,400).replace(/[\n\r\t]+/g,' ')));
  }
}

async function probeGS() {
  // Try with legacy SSL
  const agent = new https.Agent({ secureOptions: require('constants').SSL_OP_LEGACY_SERVER_CONNECT });
  try {
    const r = await axios.get('https://www.garagesales.com/garage-sales/search?location=Chicago%2C+IL&radius=25', {
      headers: { 'User-Agent': UA, 'Accept': 'text/html' }, timeout: 10000, httpsAgent: agent, validateStatus: s=>true
    });
    console.log('\n=== GarageSales | status:', r.status, '===');
    const $ = cheerio.load(r.data);
    ['.listing','.sale','.item','article','.card','.result','.post'].forEach(s => {
      try { const n=$(s).length; if(n>0) console.log('  '+s+':'+n); } catch(e){} 
    });
    console.log('  snippet:', r.data.substring(1000,3000).replace(/[\n\r\t]+/g,' ').substring(0,500));
  } catch(e) { console.log('GS error:', e.message); }
}

probeYSS().then(() => probeHiBid()).then(() => probeGS()).catch(console.error);
