import {selectBooks,parseSheetResponse,dateLabel,knownDate,eventPages,regionParts} from './model.mjs';
const byId=id=>document.getElementById(id);
const form=byId('search-form'),fields=['keyword','year','month','region','genre','sort'];
const initial=new URLSearchParams(location.search);
const pendingFilters=new Map(['year','month','region','genre'].filter(id=>initial.get(id)).map(id=>[id,initial.get(id)]));
const missingOptionLabels={
  year:year=>year==='__unknown__'?'開催年月不明':/^\d{4}$/.test(year)&&year!=='0000'?year+'年':'',
  month:month=>/^(?:[1-9]|1[0-2])$/.test(month)?month+'月':'',
  region:place=>place==='各地域'||place.includes('・')?'':place
};
let books=[],limit=25,loadSequence=0,liveLoaded=false,loadFailed=false;
const escape=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const keyFor=id=>id==='keyword'?'q':id;
function readFilters(){return Object.fromEntries(fields.map(id=>[keyFor(id),byId(id).value]));}
function options(id,items,label){
  const select=byId(id), current=pendingFilters.get(id)??select.value;
  pendingFilters.delete(id);
  if(current&&!items.some(option=>option.value===current)){
    const missingLabel=missingOptionLabels[id]?.(current);
    if(missingLabel)items.push(new Option(missingLabel+'（該当なし）',current));
  }
  select.replaceChildren(new Option(label,''),...items);
  if(items.some(option=>option.value===current))select.value=current;
}
function refreshOptions(){
  const events=books.flatMap(b=>b.events);
  const months=events.map(e=>e.date)
    .filter(date=>/^\d{4}-(?:0[1-9]|1[0-2])(?:-\d{2})?$/.test(date))
    .map(date=>date.slice(0,7)).sort();
  const period=byId('coverage-period');
  const formatMonth=month=>`${month.slice(0,4)}年${Number(month.slice(5))}月`;
  const first=months[0],last=months.at(-1);
  period.hidden=!first;
  period.textContent=first?[...new Set([first,last])].map(formatMonth).join('〜'):'';
  const years=[...new Set(events.filter(e=>knownDate(e.date)).map(e=>e.date.slice(0,4)))].sort().reverse();
  const yearOptions=years.map(year=>new Option(year+'年',year));
  if(events.some(e=>!knownDate(e.date)))yearOptions.push(new Option('開催年月不明','__unknown__'));
  options('year',yearOptions,'すべての年');
  const monthNumbers=[...new Set(events.map(e=>Number(e.date.slice(5,7))).filter(n=>n>=1&&n<=12))].sort((a,b)=>a-b);
  options('month',monthNumbers.map(month=>new Option(month+'月',month)),'すべての月');
  const places=new Set(events.flatMap(e=>regionParts(e.region)).filter(place=>place&&place!=='各地域'));
  const placeOrder=['オンライン','東京','名古屋','関西','札幌','九州','福岡','金沢','その他'];
  const ordered=[...places].sort((a,b)=>a.localeCompare(b,'ja'));
  const preferred=placeOrder.filter(place=>places.has(place));
  const remaining=ordered.filter(place=>!placeOrder.includes(place));
  const regionOptions=[...preferred,...remaining].map(place=>new Option(place,place));
  regionOptions.push(new Option('開催場所未設定','__unassigned__'));
  options('region',regionOptions,'すべての開催場所');
  const genres=['ビジネス書','文学','哲学・思想','漫画','藝術・音楽','映画','その他'];
  options('genre',genres.map(genre=>new Option(genre,genre)),'すべてのジャンル');
}
function eventLink(b,e){
  const label=`${escape(b.title)} ${escape(dateLabel(e.date))} ${escape(e.region||'開催場所未設定')}`;
  const metadata=`<span>${escape(dateLabel(e.date))}</span><span>${escape(e.region||'開催場所未設定')}</span>${e.group?`<span class="group-tag">${escape(e.group)}</span>`:''}`;
  const sourceLinks=eventPages(e);
  const isMixi=source=>new URL(source.url).hostname==='mixi.jp';
  const isBlog=source=>new URL(source.url).pathname.startsWith('/blogs/');
  const mixiLinks=sourceLinks.filter(isMixi);
  const publicLinks=sourceLinks.filter(source=>!isMixi(source));
  const eventLinks=publicLinks.filter(source=>!isBlog(source));
  const blogs=publicLinks.filter(isBlog);
  const url=eventLinks[0]?.url??blogs[0]?.url;
  const main=url?`<a class="event-link" href="${escape(url)}" target="_blank" rel="noopener" aria-label="${label}の出典ページ">${metadata}</a>`:`<span class="event-link">${metadata}</span>`;
  const disclosure=(links,title,linkLabel)=>links.length
    ?`<details class="venue-pages"><summary>${title}（${links.length}件）</summary><div>${links.map((source,i)=>`<a href="${escape(source.url)}" target="_blank" rel="noopener">${escape(linkLabel(source,i))}</a>`).join('')}</div></details>`
    :'';
  const relatedEvents=disclosure(eventLinks.slice(1),'ほかの開催ページ',(source,i)=>source.region||'開催ページ'+(i+2));
  const publicBlogs=disclosure(blogs,'公開ブログ',()=>'公開ブログ');
  const mixiRecords=mixiLinks.map((source,i)=>{
    const number=mixiLinks.length>1?' '+(i+1):'';
    return `<span class="venue-pages"><a href="${escape(source.url)}" target="_blank" rel="noopener">mixi開催記録${number}（承認要）</a></span>`;
  }).join('');
  return relatedEvents||publicBlogs||mixiRecords?`<span class="event-entry">${main}${relatedEvents}${publicBlogs}${mixiRecords}</span>`:main;
}
function render(updateUrl=true){
  const f=readFilters(),result=selectBooks(books,f),events=new Set(result.flatMap(b=>b.events.map(e=>e.eventId+'|'+e.date)));
  if(books.length)byId('result-count').innerHTML=`${result.length.toLocaleString()}作品<span class="count-detail">${events.size.toLocaleString()}件の開催・掲載記録</span>`;
  else byId('result-count').textContent=loadFailed?'データを読み込めませんでした。':'読み込み中…';
  byId('clear-keyword').hidden=!f.q;
  byId('search-actions').hidden=!pendingFilters.size&&!Object.entries(f).some(([key,value])=>value&&(key!=='sort'||value!=='newest'));
  byId('book-list').innerHTML=result.slice(0,limit).map(b=>{
    const history=[...b.events].sort((a,b)=>Number(!knownDate(a.date))-Number(!knownDate(b.date))||b.date.localeCompare(a.date));
    return `<li class="book-item"><article><h2 class="book-title">${escape(b.title)}</h2><p class="book-author">${escape(b.author||'著者・制作者未確認')}</p><div class="event-links">${history.slice(0,4).map(e=>eventLink(b,e)).join('')}</div>${history.length>4?`<details class="older-events"><summary>ほか${history.length-4}回の開催を見る</summary><div class="event-links">${history.slice(4).map(e=>eventLink(b,e)).join('')}</div></details>`:''}</article></li>`;
  }).join('');
  byId('empty-state').hidden=!books.length||result.length!==0;
  byId('show-more').hidden=result.length<=limit;
  byId('show-more').textContent=`さらに${Math.min(25,Math.max(0,result.length-limit))}作品表示`;
  if(updateUrl&&location.protocol!=='file:'){const p=new URLSearchParams();Object.entries(f).forEach(([k,v])=>{const value=pendingFilters.get(k)??v;if(value&&!(k==='sort'&&value==='newest'))p.set(k,value);});history.replaceState(null,'',location.pathname+(p.size?'?'+p:'')+location.hash);}
}
function reset(){pendingFilters.clear();for(const id of fields)byId(id).value=id==='sort'?'newest':'';limit=25;render();}
for(const id of fields){
  const v=initial.get(keyFor(id));
  if(v&&!pendingFilters.has(id))byId(id).value=v;
  byId(id).addEventListener(id==='keyword'?'input':'change',()=>{pendingFilters.delete(id);limit=25;render();});
}
form.addEventListener('submit',e=>e.preventDefault());form.addEventListener('reset',e=>{e.preventDefault();reset();});
byId('empty-reset').addEventListener('click',reset);byId('clear-keyword').addEventListener('click',()=>{byId('keyword').value='';limit=25;render();byId('keyword').focus();});byId('show-more').addEventListener('click',()=>{limit+=25;render();});
async function loadSheet(){
  const refreshButton=byId('refresh-data');
  if(refreshButton.disabled)return;
  refreshButton.disabled=true;
  const sequence=++loadSequence;
  const status=byId('source-status');status.textContent='検索シートを読み込んでいます…';
  try{
    const response=await new Promise((resolve,reject)=>{
      const callback='nekomachiSheetResponse'+sequence,script=document.createElement('script');
      const clean=()=>{clearTimeout(timer);script.remove();delete window[callback];};
      const timer=setTimeout(()=>{clean();reject(new Error('timeout'));},12000);
      window[callback]=value=>{clean();resolve(value);};
      script.onerror=()=>{clean();reject(new Error('network'));};
      const params=new URLSearchParams({gid:'390558982',range:'B8:M',headers:'1',tqx:`out:json;reqId:${sequence};responseHandler:${callback}`,refresh:String(Date.now())});
      script.src='https://docs.google.com/spreadsheets/d/1T7Rr_ubOHANtdrwtEgYrZTUuDVSKeU5JNFSxpfR23EY/gviz/tq?'+params;
      document.head.append(script);
    });
    const liveBooks=parseSheetResponse(response);
    if(!liveBooks.length)throw new Error('empty');
    books=liveBooks;liveLoaded=true;loadFailed=false;refreshOptions();render(false);status.textContent='';
  }catch{
    if(!books.length){
      loadFailed=true;
      render(false);
      status.textContent='保存済みデータとシートを読み込めませんでした。「シートを再読み込み」で再試行できます。';
    }else{
      status.textContent=liveLoaded?'シートを再取得できませんでした。直前に読み込んだデータを表示しています。':'シートを読み込めないため、保存済みのデータを表示しています。';
    }
  }finally{
    refreshButton.disabled=false;
  }
}
async function startSearch(){
  try{
    const embedded=byId('saved-books');
    const snapshot=embedded?JSON.parse(embedded.textContent):await fetch('./books.json').then(response=>{
      if(!response.ok)throw new Error('snapshot');
      return response.json();
    });
    if(!Array.isArray(snapshot?.books)||!snapshot.books.length)throw new Error('snapshot');
    books=snapshot.books;
    refreshOptions();
    render(false);
  }catch{
    books=[];
    byId('source-status').textContent='保存済みデータを読み込めませんでした。';
  }
  byId('refresh-data').disabled=false;
  setTimeout(loadSheet,0);
}
byId('refresh-data').addEventListener('click',loadSheet);
startSearch();
