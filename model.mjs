const normalize=s=>String(s??'').normalize('NFKC').toLocaleLowerCase('ja').replace(/\s+/g,' ').trim();
const bookKey=s=>normalize(s).replace(/[^\p{L}\p{N}]+/gu,'').replaceAll('ß','ss');
export function dateLabel(date){
 if(/^\d{4}-\d{2}-\d{2}$/.test(date))return date.replaceAll('-','/');
 if(/^\d{4}-\d{2}$/.test(date))return date.replace('-','/')+'（日付不明）';
 if(/^\d{4}$/.test(date))return date+'年（月日不明）';
 return '開催年月不明';
}
export const knownDate=date=>/^\d{4}(?:-\d{2})?(?:-\d{2})?$/.test(date);
export const regionParts=region=>String(region??'').split('・').filter(Boolean);
function sheetDate(value,yearValue,monthValue){
 const raw=String(value).trim();
 const google=raw.match(/^Date\(\s*(\d{4}),\s*(-?\d+),\s*(\d{1,2})(?:,\s*\d{1,2},\s*\d{1,2},\s*\d{1,2}(?:,\s*\d{1,3})?)?\s*\)$/);
 const written=raw.match(/^(\d{4})(?:[-/](\d{1,2})(?:[-/](\d{1,2}))?)?$/);
 const parsed=google??written;
 const sheetYear=String(yearValue).trim();
 const year=parsed?.[1]??sheetYear;
 if(!/^\d{4}$/.test(year)||year==='0000')return '年月未記載';
 const rawMonth=google?Number(google[2])+1:Number(written?.[2]);
 const validMonth=month=>Number.isInteger(month)&&month>=1&&month<=12;
 const separateMonth=Number(monthValue);
 const month=validMonth(rawMonth)?rawMonth:
  (!sheetYear||sheetYear===year)&&validMonth(separateMonth)?separateMonth:null;
 if(!month)return year;
 const yearMonth=year+'-'+String(month).padStart(2,'0');
 const day=Number(parsed?.[3]);
 if(!validMonth(rawMonth)||!Number.isInteger(day)||day<1||day>31)return yearMonth;
 const date=yearMonth+'-'+String(day).padStart(2,'0');
 const parsedDate=new Date(date+'T00:00:00Z');
 return Number.isNaN(parsedDate.valueOf())||parsedDate.toISOString().slice(0,10)!==date?yearMonth:date;
}
function eventUrl(value){
 try{const u=new URL(value);return ['https:','http:'].includes(u.protocol)&&['nekomachi-club.com','www.nekomachi-club.com','bookreading.nekomachi-club.com','www.bookreading.nekomachi-club.com','mixi.jp'].includes(u.hostname)?u.href:'';}catch{return '';}
}
export function eventPages(event){
 const pages=new Map();
 const sources=[event,...(event.sources??[])];
 for(const source of sources){
  const raw=source.url??(source.eventId&&!source.eventId.startsWith('legacy-')?'https://nekomachi-club.com/events/'+source.eventId:'');
  for(const value of raw.split(/\s+/)){
   const url=eventUrl(value);
   if(!url)continue;
   const existing=pages.get(url);
   const region=source===event?'':source.region;
   if(!existing||(!existing.region&&region))pages.set(url,{url,region});
  }
 }
 return [...pages.values()];
}
export function selectBooks(books,filters={}){
 const tokens=normalize(filters.q).split(' ').filter(Boolean);
 return books.flatMap(b=>{
  const workText=normalize(b.title+' '+b.author);
  const events=b.events.filter(e=>{
   const searchable=workText+' '+normalize(e.group);
   return tokens.every(token=>searchable.includes(token))
    &&(!filters.genre||String(e.genre??'').split(/[/／]/).some(genre=>genre.trim()===filters.genre))
    &&(!filters.year||(filters.year==='__unknown__'?!knownDate(e.date):e.date.slice(0,4)===String(filters.year)))
    &&(!filters.month||Number(e.date.slice(5,7))===Number(filters.month))
    &&(!filters.region||(filters.region==='__unassigned__'?!e.region:e.region===filters.region||regionParts(e.region).includes(filters.region)));
  });
  return events.length?[{...b,events}]:[];
 }).sort((a,b)=>{
  if(filters.sort==='title')return a.title.localeCompare(b.title,'ja');
  if(filters.sort==='author')return a.author.localeCompare(b.author,'ja')||a.title.localeCompare(b.title,'ja');
  const da=a.events.map(e=>e.date).filter(knownDate).sort(),db=b.events.map(e=>e.date).filter(knownDate).sort();
  if(!da.length||!db.length)return Number(!da.length)-Number(!db.length)||a.title.localeCompare(b.title,'ja');
  return filters.sort==='oldest'?da[0].localeCompare(db[0])||a.title.localeCompare(b.title,'ja'):db.at(-1).localeCompare(da.at(-1))||a.title.localeCompare(b.title,'ja');
 });
}
export function parseSheetResponse(response){
 if(response.status==='error'||!response.table?.rows)throw new Error('シートを読み込めませんでした');
 const requiredHeaders=['書名・作品名','著者・制作者','ジャンル','開催場所','運営（旧分科会）','年','月','開催日','企画','開催ページURL'];
 const headers=(response.table.cols??[]).map(column=>String(column?.label??'').trim());
 const indexes=new Map();
 for(const header of requiredHeaders){
  const index=headers.indexOf(header);
  if(index<0||index!==headers.lastIndexOf(header))throw new Error('シートの列を特定できませんでした');
  indexes.set(header,index);
 }
 const byBook=new Map();
 for(const row of response.table.rows){
  const value=header=>{const cell=row.c?.[indexes.get(header)];return cell?.v??cell?.f??'';};
  const title=String(value('書名・作品名')).trim(),author=String(value('著者・制作者')).trim();if(!title)continue;
  const date=sheetDate(value('開催日'),value('年'),value('月'));
  // The sheet lists approved public links in 開催ページURL. Other columns are not link sources.
  const urls=[...new Set(String(value('開催ページURL')).trim().split(/\s+/).map(eventUrl).filter(Boolean))];
  const key=bookKey(title)+'\u0000'+bookKey(author);
  if(!byBook.has(key))byBook.set(key,{id:'sheet-'+byBook.size,title,author,events:[]});
  const url=urls[0]??'',region=String(value('開催場所')),group=value('運営（旧分科会）')==='指定なし'?'':String(value('運営（旧分科会）')),series=String(value('企画'));
  const eventKey=url||[region,group,series,knownDate(date)?'':title].join('|');
  const genre=String(value('ジャンル')).trim();
  const event={date,region,group,genre,series,url,eventId:url.includes('/events/')?url.split('/').at(-1):'legacy-'+eventKey+'|'+date};
  if(urls.length>1)event.sources=urls.map(url=>({url}));byBook.get(key).events.push(event);
 }
 return [...byBook.values()];
}

