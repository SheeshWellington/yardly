const axios = require('./node_modules/axios').default;
const cheerio = require('./node_modules/cheerio');
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';

async function fullYSSEvent() {
  const r = await axios.get('https://www.yardsalesearch.com/garage-sales.html?zip=60604&r=25', {
    headers: { 'User-Agent': UA, 'Accept': 'text/html' }, timeout: 12000,
  });
  const $ = cheerio.load(r.data);
  // Print eventList data attrs
  const el = $('.eventList').first();
  console.log('eventList attrs:', el.attr('data-lat'), el.attr('data-lon'), el.attr('data-radius'));
  // Print full HTML of a non-featured event (event 5+)
  $('.event').slice(5,8).each((i, ev) => {
    const html = $(ev).html().replace(/[\n\r\t]+/g,' ');
    console.log('\n--- event '+i+' ---');
    console.log(html.substring(0, 1200));
  });
  // Also try microdata extraction
  $('[itemtype*=Event]').slice(0,3).each((i, ev) => {
    const title = $(ev).find('[itemprop=name]').text().trim();
    const addr = $(ev).find('[itemprop=streetAddress]').text().trim() || $(ev).find('[itemprop=address]').text().trim();
    const locality = $(ev).find('[itemprop=addressLocality]').text().trim();
    const region = $(ev).find('[itemprop=addressRegion]').text().trim();
    const zip = $(ev).find('[itemprop=postalCode]').text().trim();
    const start = $(ev).find('[itemprop=startDate]').attr('content') || $(ev).find('[itemprop=startDate]').text().trim();
    const url = $(ev).find('[itemprop=url]').attr('content') || $(ev).find('a').first().attr('href');
    const img = $(ev).find('[itemprop=image]').attr('src') || $(ev).find('img').first().attr('data-src');
    const desc = $(ev).find('[itemprop=description]').text().trim().substring(0,100);
    console.log('\nMicrodata event'+i+':', JSON.stringify({title,addr,locality,region,zip,start,url,img,desc}));
  });
}

async function probeAlternatives() {
  const sites = [
    ['Locanto', 'https://chicago.locanto.net/tag/garage-sale/'],
    ['AmericanListed', 'https://www.americanlisted.com/illinois/garage_sales/'],
    ['Oodle', 'https://www.oodle.com/for-sale/garage-sale/chicago-il/'],
    ['Trovit', 'https://trovit.com/index.php/cod.classifieds_results/type.1/what_d.garage%20sale/where_d.chicago%20il'],
    ['GarageSaleTracker', 'https://www.garagesaletracker.com/search?zip=60604&radius=25'],
    ['EstateSales_net_nokey', 'https://www.estatesales.net/IL/Chicago/60604/estate-sales'],
  ];
  for (const [name, url] of sites) {
    try {
      const r = await axios.get(url, {
        headers: { 'User-Agent': UA, 'Accept': 'text/html' }, timeout: 8000, validateStatus: s=>true,
      });
      console.log(name, '| status:', r.status, '| bytes:', r.data?.length);
      if (r.status === 200) {
        const $ = cheerio.load(r.data);
        const selectors = ['.listing','.sale','.item','article','.result','.event','.classified','.ad','.post'];
        const found = selectors.filter(s => { try { return $(s).length > 0; } catch(e){return false;} });
        if (found.length) console.log('  Selectors:', found.map(s => s+':'+$(s).length).join(', '));
        if (r.data.includes('__NEXT_DATA__')) console.log('  ** Has __NEXT_DATA__');
        if (r.data.includes('window.pageData')) console.log('  ** Has window.pageData');
      }
    } catch(e) { console.log(name, '| ERROR:', e.message.substring(0,60)); }
  }
}

fullYSSEvent().then(() => probeAlternatives()).catch(console.error);
