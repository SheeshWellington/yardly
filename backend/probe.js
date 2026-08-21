const axios = require('./node_modules/axios').default;
const cheerio = require('./node_modules/cheerio');
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';

async function probe(name, url) {
  try {
    const r = await axios.get(url, {
      headers: { 'User-Agent': UA, 'Accept': 'text/html', 'Accept-Language': 'en-US,en;q=0.9' },
      timeout: 12000, validateStatus: s => true,
    });
    console.log('\n=== ' + name + ' | status:' + r.status + ' | bytes:' + (r.data&&r.data.length) + ' ===');
    if (r.status === 200 && r.data) {
      const $ = cheerio.load(r.data);
      ['.eventList','.event','.listing','.sale-item','article','.result','.auction-item','.lot','.card','[itemtype*=Event]','.row','li.media'].forEach(s => {
        try { const n = $(s).length; if(n>0) console.log('  '+s+': '+n); } catch(e){}
      });
      if (r.data.includes('__NEXT_DATA__')) console.log('  ** Has __NEXT_DATA__');
      if (r.data.includes('window.pageData')) console.log('  ** Has window.pageData');
      console.log('  snippet[2000:4500]:', r.data.substring(2000,4500).replace(/[\n\r\t]+/g,' ').substring(0,700));
    }
  } catch(e) { console.log(name + ' ERROR: ' + e.message); }
}

Promise.all([
  probe('YardSaleSearch', 'https://www.yardsalesearch.com/garage-sales.html?zip=60604&r=25'),
  probe('AuctionZip', 'https://www.auctionzip.com/cgi-bin/auctionzip.cgi?pageName=searchresults&stateabbrev=IL&zip=60604&radius=25&catid=0'),
  probe('HiBid', 'https://hibid.com/auctions?lat=41.8781&lng=-87.6298&radius=25'),
  probe('GarageSales', 'https://www.garagesales.com/garage-sales/search?location=Chicago%2C+IL&radius=25'),
]).catch(console.error);
