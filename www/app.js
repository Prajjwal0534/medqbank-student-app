import icons from './icons.js';
import { authClient, authConfigured } from './auth-client.js';
import { trackNames, tracks, formatNames, blankProfile, unpack, dateKey, attemptFor, recordAttempt, setOutcome, rowsFor, orderPractice, revisionRows, statsFor, newSession, scoreQuestion, toggle } from './model.js';

const app = document.querySelector('#app');
const modal = document.querySelector('#dialog');
const live = document.querySelector('#announcement');
const guestStorageKey = 'medqbank.student.v1';
const profileKey = account => account ? guestStorageKey+'.account.'+account.id : guestStorageKey;
const sections = {
  home:['Home','House'], bank:['Question Bank','LibraryBig'], tests:['Tests','ClipboardList'],
  revision:['Revision','Bookmark'], progress:['Progress','ChartNoAxesColumn']
};
const revisions = {
  incorrect:['Incorrect questions','RotateCcw','Try questions you missed or marked for review.'],
  bookmarks:['Bookmarks','Bookmark','Revisit questions you saved.'],
  attempted:['Previously attempted','CheckCircle2','Go back through questions you have studied.'],
  unanswered:['Unanswered','CircleDot','Work through questions you have yet to attempt.'],
  due:['Due for revision','CalendarDays','Revisit missed questions after a day and other questions after a week.']
};
const firstProfessionalSubjects = ['Anatomy','Physiology','Biochemistry'];
const h = value=>String(value??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
const num = value=>new Intl.NumberFormat('en-IN').format(value);
const href = (page,arg='')=>'#/'+page+(arg?'/'+encodeURIComponent(arg):'');
const state = {
  profile:blankProfile(), account:null, access:'signed-out', client:null, catalog:null, page:'home', arg:'', version:0, busy:false,
  resources:null, records:new Map(), chapters:new Map(), search:null,
  bankFilter:{format:'',topic:'',query:'',limit:20},
  test:{chapter:'',quantity:10,duration:15,mode:'exam',difficulty:'',source:'',advanced:false},
  visitError:'', storageError:false, mediaUrls:new Map(), mediaRequests:new Map()
};
let searchTimer;
let lastFocus;
let sessionFinishedError = false;
let accessSequence = 0;
let contentGeneration = 0;
const publicStudy = document.querySelector('#public-study').innerHTML;

function icon(name, size = '') {
  const content = (icons[name] || []).map(([tag,attrs]) => '<'+tag+' '+Object.entries(attrs)
    .map(([key,value]) => key+'="'+h(value)+'"').join(' ')+'/>').join('');
  return '<svg class="icon '+size+'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+content+'</svg>';
}
const badge = (label,style='')=>'<span class="badge '+style+'">'+h(label)+'</span>';
const action = (label,name,{glyph='',style='',data='',title='',disabled=false}={})=>
  '<button type="button" class="button '+style+'" data-action="'+name+'" '+data+(title?' title="'+h(title)+'"':'')+(disabled?' disabled':'')+'>'+
  (glyph?icon(glyph):'')+(label?'<span>'+h(label)+'</span>':'')+'</button>';
const link = (label,page,arg='',glyph='',style='')=>
  '<a class="button '+style+'" href="'+href(page,arg)+'">'+(glyph?icon(glyph):'')+'<span>'+h(label)+'</span></a>';
const glyph = (name,style='')=>'<span class="glyph '+style+'">'+icon(name)+'</span>';
const formatIcons = {mcq:'ListChecks',image:'Image',written:'NotebookPen'};
const formatGuidance = {
  mcq:'Choose one answer.',
  image:'Look at the question figure, then choose one answer.',
  written:'Recall your answer, then reveal the model answer.'
};
function formatMarker(format) {
  return '<span class="format-marker format-'+format+'">'+icon(formatIcons[format],'small')+h(formatNames[format])+'</span>';
}
const pageHead = (title,detail='',extra='')=>'<div class="page-head"><div><h1>'+h(title)+'</h1>'+
  (detail?'<p>'+h(detail)+'</p>':'')+'</div>'+extra+'</div>';
const empty = (title,detail='',extra='')=>'<section class="surface empty"><h2>'+h(title)+'</h2>'+
  (detail?'<p>'+h(detail)+'</p>':'')+extra+'</section>';
const track = ()=>state.profile.track;
const chapter = id=>state.catalog.chapters.find(item=>item.id===id);
const entry = id=>state.catalog.byId.get(id);
const session = ()=>state.profile.sessions[track()];
const available = (filters={}, t=track())=>rowsFor(state.catalog,t,filters);
const status = text=>{ live.textContent = text; };
const counts = rows=>statsFor(state.profile,rows);

function readProfile() {
  try {
    state.profile=blankProfile();
    const stored=JSON.parse(localStorage.getItem(profileKey(state.account)));
    if (stored && Object.hasOwn(trackNames, stored.track)) state.profile = {...blankProfile(),...stored};
  } catch { state.storageError=true; }
}
function persist() {
  try { localStorage.setItem(profileKey(state.account),JSON.stringify(state.profile)); state.storageError=false; }
  catch { state.storageError=true; status('This browser could not save your study progress.'); }
}
function setTheme() {
  document.documentElement.dataset.theme=state.profile.theme==='system'?'light':state.profile.theme;
}
async function contentRow(id,kind) {
  if (state.access!=='approved'||!state.client) throw new Error('An approved MedQBank account is required.');
  const client=state.client;
  const generation=contentGeneration;
  const {data,error}=await client.from('medqbank_content').select('payload').eq('id',id).eq('kind',kind).maybeSingle();
  if (generation!==contentGeneration||state.access!=='approved') throw new Error('Study access changed.');
  if (error||!data) {
    if(state.catalog&&(!data||error?.code==='42501')) void refreshAccess();
    throw new Error('This study material could not be loaded. Check your access and try again.');
  }
  return data.payload;
}
async function dataFile(name) {
  return JSON.parse(await contentRow(name,'json'));
}
async function figureUrl(id) {
  if (state.mediaUrls.has(id)) return state.mediaUrls.get(id);
  if (!state.mediaRequests.has(id)) {
    const generation=contentGeneration;
    const fetchImage=contentRow(id,'webp').then(base64=>{
      if(generation!==contentGeneration||state.access!=='approved') throw new Error('Study access changed.');
      const bytes=Uint8Array.from(atob(base64),char=>char.charCodeAt(0));
      const url=URL.createObjectURL(new Blob([bytes],{type:'image/webp'}));
      state.mediaUrls.set(id,url);
      return url;
    }).finally(()=>{
      if (state.mediaRequests.get(id)===fetchImage) state.mediaRequests.delete(id);
    });
    state.mediaRequests.set(id,fetchImage);
  }
  return state.mediaRequests.get(id);
}
function hydrateFigures(scope = app) {
  for (const image of scope.querySelectorAll('img[data-protected-figure]')) {
    figureUrl(image.dataset.protectedFigure).then(url=>{
      if (image.isConnected) image.src=url;
    }).catch(()=>{
      if (image.isConnected) image.alt='Figure unavailable. Check your connection and try again.';
    });
  }
}
function getChapter(id) {
  if (!state.chapters.has(id)) {
    const request=dataFile(id).then(records=>{
      if(state.chapters.get(id)===request) records.forEach(q=>state.records.set(q.id,q));
      return records;
    }).catch(error=>{
      if(state.chapters.get(id)===request) state.chapters.delete(id);
      throw error;
    });
    state.chapters.set(id,request);
  }
  return state.chapters.get(id);
}
async function getQuestion(id) {
  if (state.records.has(id)) return state.records.get(id);
  const row=entry(id);
  if (!row) return null;
  await getChapter(row.chapter);
  return state.records.get(id);
}
async function getResources() {
  if(!state.resources) {
    const request=dataFile('resources').then(data=>{
      if(state.resources===request) state.assetData=data;
      return data;
    }).catch(error=>{
      if(state.resources===request) state.resources=null;
      throw error;
    });
    state.resources=request;
  }
  return state.resources;
}

function activeSection() {
  if (['study','results'].includes(state.page)) return session()?.origin==='test'?'tests':session()?.origin==='revision'?'revision':'bank';
  return state.page==='credits'?'home':state.page;
}
function nav(preview) {
  return Object.entries(sections).map(([key,[label,name]])=>{
    const gated=preview&&key!=='home';
    const target=gated?'./auth.html?next='+key:href(key);
    const attributes=gated?' data-access-page="'+key+'"':'';
    return '<a class="nav-link" href="'+target+'"'+attributes+
      (key===(preview?'home':activeSection())?' aria-current="page"':'')+'>'+icon(name)+'<span>'+label+'</span></a>';
  }).join('');
}
function brand() {
  return '<a class="brand" href="#/home" aria-label="MedQBank home"><img src="./icon.svg" alt="" width="36" height="36"><span>MedQBank</span></a>';
}
function shell(content,preview=false) {
  const study = !preview&&state.page==='study';
  const current = trackNames[track()];
  const trackSwitch='<button type="button" class="track-button" data-action="choose-track" aria-label="Switch preparation track">'+
    icon('GraduationCap')+'<span>'+h(current)+'</span>'+icon('ChevronDown','chevron')+'</button>';
  const account = preview&&state.account
    ? action('Sign out','sign-out',{style:'outline account-button'})
    : state.account
    ? action('Account','account',{style:'outline account-button'})
    : '<a class="button outline account-button" href="./auth.html">Sign in</a>';
  const theme = action('', 'theme', {glyph:state.profile.theme==='dark'?'Sun':'Moon',style:'icon-button',data:'aria-label="Toggle dark mode"',title:'Toggle dark mode'});
  const navigation=nav(preview);
  const credits=preview?'':'<div class="side-footer">'+link('Image credits','credits','','','quiet')+'</div>';
  return '<div class="shell'+(study?' taking-test':'')+'"><aside class="sidebar">'+brand()+
    '<nav aria-label="Main navigation">'+navigation+'</nav>'+credits+'</aside><div class="workspace"><header class="topbar"><div class="top-left">'+
    '<div class="mobile-brand">'+brand()+'</div>'+
    (preview?'<span class="desk-title">Student portal</span>':study?'<span class="desk-title">Question practice</span>':'')+
    '</div><div class="header-actions">'+(preview?'':(state.page==='home'||study?'':trackSwitch)+theme)+account+'</div></header><main id="main" class="main'+(study?' focus-main':'')+
    '" tabindex="-1">'+(state.storageError?'<p class="notice warn">This browser could not save your progress.</p>':'')+
    content+'</main></div><nav class="bottom-nav" aria-label="Mobile navigation">'+navigation+'</nav></div>';
}
function render(content) {
  app.innerHTML=shell(content);
  hydrateFigures();
}
function renderShellState() {
  if (state.page==='home') render(homePage());
  else if (state.page==='tests') render(testsPage());
  else if (state.page==='revision') render(revisionPage());
  else if (state.page==='progress') render(progressPage());
}

function trackEmpty() {
  return empty('Anatomy is ready to explore','The saved questions cover First Professional Anatomy. Exam tracks show the practice styles recorded in your question bank.',
    action('Switch track','choose-track',{glyph:'GraduationCap',style:'primary'}));
}
function numericProgress(attempted,total) {
  return '<progress value="'+attempted+'" max="'+Math.max(1,total)+'" aria-label="'+attempted+' of '+total+' questions practised"></progress>';
}
function currentQuestionContext(s) {
  const current = s && entry(s.ids[s.index]);
  return current ? (chapter(current.chapter)?.title||'Anatomy')+' · Question '+(s.index+1)+' of '+s.ids.length : 'First Professional Anatomy';
}
function quickRows() {
  const all=available({playable:true}).filter(row=>row.format!=='written');
  const first=all[0]?.chapter;
  return orderPractice(all.filter(row=>row.chapter===first),state.profile).slice(0,10);
}
function homePage() {
  const rows=available();
  const active = session();
  const canResume=active&&!active.finished;
  const today=Object.keys(state.profile.days[dateKey()]?.[track()]||{}).length;
  const total=counts(rows).attempted;
  const chapterCount=new Set(rows.map(row=>row.chapter)).size;
  const names=track()==='first'?firstProfessionalSubjects:rows.length?['Anatomy']:[];
  const subjectRows=names.map((name,i)=>{
    const all = name==='Anatomy'?rows.length:0;
    const tried = name==='Anatomy'?total:0;
    const content=glyph(['BookOpen','Activity','FlaskConical'][i%3],['green','blue','sand'][i%3])+
      '<span class="subject-name"><strong>'+h(name)+'</strong><small>'+(all?num(all)+' questions · '+chapterCount+' chapters':'Questions pending')+'</small></span>'+
      '<span class="subject-count"><strong>'+num(tried)+'</strong><small>practised</small></span>';
    return all?'<a class="subject-row" href="#/bank">'+content+icon('ChevronRight','trailing')+'</a>':'<div class="subject-row quiet-row">'+content+'<span class="reserved-arrow" aria-hidden="true"></span></div>';
  }).join('');
  const trackLabel=rows.length&&track()!=='first'?'Anatomy practice':rows.length?'Anatomy':'Choose a study track';
  const latest = canResume?entry(active.ids[active.index]):null;
  const quick=quickRows();
  const start = rows.length?action(canResume?'Continue studying':'Start practice',canResume?'resume':'quick-start',{glyph:'Play',style:'primary'}):
    action('Switch track','choose-track',{glyph:'GraduationCap',style:'primary'});
  const recent=Object.entries(state.profile.recent[track()]||{}).sort((a,b)=>b[1]-a[1]).slice(0,3);
  return pageHead('Home')+
    '<section class="study-panel"><div class="next-study"><p class="section-label">Your preparation</p>'+
    '<button type="button" data-action="choose-track" class="study-track">'+h(trackNames[track()])+icon('ChevronDown','small')+'</button>'+
    '<h2>'+h(latest?'Continue '+(active.origin==='test'?'your test':'Anatomy'):trackLabel)+'</h2><p>'+h(canResume?currentQuestionContext(active):
      quick.length?chapter(quick[0].chapter).title+' · '+quick.length+'-question practice':'Explore the saved Anatomy question bank.')+'</p>'+start+'</div>'+
    '<div class="study-counts"><div><span class="count-value">'+num(today)+'</span><span>Practised today</span></div>'+
    '<div><span class="count-value">'+num(total)+'</span><span>Practised overall</span></div></div></section>'+
    '<section class="section"><div class="section-head"><h2>Subjects</h2>'+link('Question Bank','bank','','','quiet')+'</div>'+
    (subjectRows?'<div class="surface subjects">'+subjectRows+'</div>':empty('Questions pending','Choose First Professional MBBS to browse the full Anatomy bank.'))+'</section>'+
    (recent.length?'<section class="section"><div class="section-head"><h2>Recently studied</h2></div><div class="surface">'+
       recent.map(([id])=>'<a class="simple-row" href="'+href('bank',id)+'">'+icon('BookOpen')+'<strong>'+h(chapter(id)?.title)+'</strong>'+
         '<span class="row-count">'+num(counts(available({chapter:id})).attempted)+' practised</span>'+icon('ChevronRight','trailing')+'</a>').join('')+'</div></section>':'');
}

function chapterRows(rows) {
  return state.catalog.chapters.map(ch=>{
    const found=rows.filter(row=>row.chapter===ch.id);
    if (!found.length) return '';
    const attempted=counts(found).attempted;
    return '<div class="chapter-row"><a class="chapter-main" href="'+href('bank',ch.id)+'"><div class="chapter-title"><strong>'+h(ch.title)+
      '</strong>'+icon('ChevronRight','small')+'</div><span>'+num(attempted)+' of '+num(found.length)+' practised</span>'+
      numericProgress(attempted,found.length)+'</a>'+
      action(attempted?'Continue':'Start','chapter-start',{style:'outline small-button',data:'data-id="'+h(ch.id)+'"',disabled:!found.some(row=>row.playable)})+'</div>';
  }).join('');
}
function bankHeader(ch) {
  return ch?'<a class="back-link" href="#/bank">'+icon('ChevronLeft')+' Anatomy</a>'+
    pageHead(ch.title,num(available({chapter:ch.id}).length)+' questions',action('Start chapter','chapter-start',
      {glyph:'Play',style:'primary',data:'data-id="'+h(ch.id)+'"',disabled:!available({chapter:ch.id,playable:true}).length})):
    pageHead('Question Bank','Browse Anatomy by chapter or find a particular question.',badge('Editorial draft'));
}
function searchBox() {
  return '<label class="searchbox">'+icon('Search')+'<span class="sr-only">Search questions and topics</span><input id="bank-search" type="search" placeholder="Search chapters, topics or questions" value="'+
    h(state.bankFilter.query)+'" autocomplete="off"></label>';
}
function typeFilters(rows) {
  const groups=[['','All questions'],['mcq','Text MCQs'],['image','Image MCQs'],['written','Short answers']];
  return '<div class="segments" aria-label="Question format">'+groups.map(([id,label])=>{
    const count=rows.filter(row=>!id||row.format===id).length;
    return '<button type="button" class="'+(id?'format-'+id:'')+'" data-action="format" data-id="'+id+'" aria-pressed="'+(state.bankFilter.format===id)+'">'+
      (id?icon(formatIcons[id],'small'):'')+'<span>'+label+'</span><small>'+num(count)+'</small></button>';
  }).join('')+'</div>';
}
function field(label,name,choices,value,attrs='') {
  return '<label class="field"><span>'+h(label)+'</span><select name="'+name+'" '+attrs+'>'+choices.map(([id,title])=>
    '<option value="'+h(id)+'"'+(String(id)===String(value)?' selected':'')+'>'+h(title)+'</option>').join('')+'</select></label>';
}
function bankPage() {
  const ch=chapter(state.arg);
  const rows=available(ch?{chapter:ch.id}:{});
  if (!rows.length) return bankHeader(ch)+trackEmpty();
  const topics=ch?ch.topics.filter(t=>rows.some(q=>q.topic===t.id)):[];
  return bankHeader(ch)+'<section class="bank-controls">'+searchBox()+typeFilters(rows)+
    (ch?field('Topic','topic',[['','All topics'],...topics.map(t=>[t.id,t.title])],state.bankFilter.topic,'data-filter="topic"'):'')+
    '</section><div id="bank-results" aria-live="polite"></div>';
}
function questionRows(rows,lookup) {
  const shown=rows.slice(0,state.bankFilter.limit);
  if (!shown.length) return empty('No matching questions','Try a different search or filter.');
  return '<div class="section-head result-head"><h2>'+num(rows.length)+' '+(rows.length===1?'question':'questions')+'</h2></div>'+
    '<div class="surface">'+shown.map(row=>{
      const current=lookup.get(row.id);
      if (!current) return '';
      const title=current.stem;
      const progress=attemptFor(state.profile,row.id);
      return '<button class="question-row" data-action="open-question" data-id="'+h(row.id)+'" type="button"><span class="question-row-copy">'+
        '<span class="question-row-format">'+formatMarker(row.format)+(progress?'<span class="row-status">Practised</span>':'')+'</span>'+
        '<strong>'+h(title)+'</strong><small>'+h(current.subtopic)+
        (!row.playable?' · Private-review figure':'')+'</small></span>'+icon('ChevronRight','trailing')+'</button>';
    }).join('')+'</div>'+
    (rows.length>shown.length?'<div class="load-more">'+action('Show more questions','more',{style:'outline'})+'</div>':'');
}
async function bankResults() {
  const mount=document.querySelector('#bank-results');
  if (!mount) return;
  const q=state.bankFilter.query.trim().toLowerCase();
  const key=state.arg+'|'+q+'|'+state.bankFilter.format+'|'+state.bankFilter.topic;
  mount.dataset.key=key;
  const ch=chapter(state.arg);
  const rows=available({chapter:ch?.id, topic:state.bankFilter.topic, format:state.bankFilter.format});
  try {
    if (!ch&&!q) {
      mount.innerHTML=rows.length?'<div class="section-head result-head"><h2>Chapters</h2><span>'+num(rows.length)+' questions</span></div><div class="surface chapter-list">'+chapterRows(rows)+'</div>':
        empty('No matching chapters','Try a different question format.');
      state.visibleRows=rows;
      return;
    }
    let lookup;
    if (ch) {
      if (!state.chapters.has(ch.id)) mount.innerHTML='<p class="loading">Loading questions…</p>';
      await getChapter(ch.id);
      lookup=state.records;
    } else {
      if (!state.search) mount.innerHTML='<p class="loading">Searching Anatomy…</p>';
      state.search ??= dataFile('search').then(items=>new Map(items.map(([id,stem,subtopic])=>[id,{stem,subtopic}])))
        .catch(error=>{state.search=null;throw error;});
      lookup=await state.search;
    }
    if (!mount.isConnected||mount.dataset.key!==key) return;
    const filtered=q?rows.filter(row=>{
      const record=lookup.get(row.id);
      const topic=chapter(row.chapter).topics.find(t=>t.id===row.topic);
      const haystack=[row.id,record?.stem,record?.subtopic,chapter(row.chapter).title,topic?.title].join(' ').toLowerCase();
      return q.split(/\s+/).every(word=>haystack.includes(word));
    }):rows;
    state.visibleRows=filtered;
    mount.innerHTML=questionRows(filtered,lookup);
  } catch (error) { if(mount.isConnected) mount.innerHTML=empty('The question list could not be loaded',error.message,action('Try again','search-again',{style:'outline'})); }
}

function eligibleTest() {
  const settings=state.test;
  const rows=available({chapter:settings.chapter,difficulty:settings.difficulty,playable:true}).filter(row=>row.format!=='written');
  return settings.source?revisionRows(rows,state.profile,settings.source):rows;
}
function testsPage() {
  const all=available({playable:true}).filter(row=>row.format!=='written');
  const prior=state.profile.tests.filter(item=>item.track===track()).slice(0,4);
  if (!all.length) return pageHead('Tests','Build a practice test for your preparation track.')+trackEmpty();
  const chapterOptions=state.catalog.chapters.filter(c=>all.some(row=>row.chapter===c.id)).map(c=>[c.id,c.title]);
  const pool=eligibleTest();
  const planned=Math.min(pool.length,Number(state.test.quantity));
  const form='<form id="test-form" class="surface form-panel"><h2>Build a test</h2><div class="form-grid">'+
    field('Chapter','chapter',[['','All Anatomy chapters'],...chapterOptions],state.test.chapter)+
    field('Questions','quantity',[5,10,20,30,40].map(value=>[value,String(value)]),state.test.quantity)+
    field('Mode','mode',[['exam','Timed test'],['tutor','Tutor mode']],state.test.mode)+
    (state.test.mode==='exam'?field('Time limit','duration',[5,10,15,20,30,45,60].map(value=>[value,value+' minutes']),state.test.duration):'')+
    '</div><details class="advanced"'+(state.test.advanced?' open':'')+'><summary>'+icon('SlidersHorizontal')+' Advanced filters'+icon('ChevronDown','small')+
    '</summary><div class="form-grid">'+field('Difficulty','difficulty',[['','All levels'],...Array.from(new Set(all.map(q=>q.difficulty))).filter(Boolean).sort().map(x=>[x,x])],state.test.difficulty)+
    field('Questions from','source',[['','All questions'],['unanswered','Unused'],['incorrect','Incorrect'],['bookmarks','Bookmarked']],state.test.source)+
    '</div></details><div class="form-end"><span>'+num(pool.length)+' available'+(planned&&planned<Number(state.test.quantity)?' · '+planned+' will be included':'')+'</span>'+
    '<button type="submit" class="button primary"'+(planned?'':' disabled')+'>'+icon('Play')+'<span>Start '+(state.test.mode==='exam'?'test':'practice')+'</span></button></div></form>';
  return pageHead('Tests','Create a set of Anatomy MCQs in a few taps.')+form+
    (prior.length?'<section class="section"><div class="section-head"><h2>Recent tests</h2></div>'+testHistory(prior)+'</section>':'');
}
function testHistory(items) {
  return '<div class="surface">'+items.map(test=>'<div class="simple-row">'+glyph('ClipboardList','green')+
    '<span class="subject-name"><strong>'+h(test.title)+'</strong><small>'+new Intl.DateTimeFormat('en-IN',{day:'numeric',month:'short'}).format(test.ended)+'</small></span>'+
    '<strong>'+test.correct+' / '+test.total+'</strong></div>').join('')+'</div>';
}
function weakTopics(rows) {
  const grouped=new Map();
  rows.forEach(row=>{
    const attempt=attemptFor(state.profile,row.id);
    if (!attempt||typeof attempt.correct!=='boolean') return;
    const group=grouped.get(row.topic)||{chapter:row.chapter,topic:row.topic,scored:0,incorrect:0};
    group.scored++;
    if (!attempt.correct) group.incorrect++;
    grouped.set(row.topic,group);
  });
  return [...grouped.values()].filter(topic=>topic.incorrect).sort((a,b)=>b.incorrect/a.scored-a.incorrect/b.scored||b.incorrect-a.incorrect).slice(0,4);
}
function revisionPage() {
  const rows=available({playable:true});
  if (!rows.length) return pageHead('Revision')+trackEmpty();
  const groups=Object.entries(revisions).map(([id,[title,name,detail]])=>{
    const total=revisionRows(rows,state.profile,id).length;
    return '<article class="revision-row">'+glyph(name,'green')+'<div class="revision-copy"><h2>'+h(title)+'</h2><p>'+h(detail)+'</p></div>'+
      '<span class="row-count">'+num(total)+'</span>'+action('Practise','revision-start',{style:'outline small-button',data:'data-id="'+id+'"',disabled:!total})+'</article>';
  }).join('');
  const weak=weakTopics(rows);
  return pageHead('Revision','Start a session from your saved or missed questions.')+'<div class="surface">'+groups+'</div>'+
    (weak.length?'<section class="section"><div class="section-head"><h2>Topics to revisit</h2></div><div class="surface">'+weak.map(item=>{
      const name=chapter(item.chapter).topics.find(topic=>topic.id===item.topic).title;
      return '<div class="simple-row">'+glyph('Focus','sand')+'<div class="subject-name"><strong>'+h(name)+'</strong><small>'+
        item.incorrect+' missed</small></div>'+action('Practise','weak-start',{style:'outline small-button',data:'data-id="'+h(item.topic)+'"'})+'</div>';
    }).join('')+'</div></section>':'');
}
function recentDays() {
  return Array.from({length:7},(_,i)=>{
    const date=new Date(); date.setDate(date.getDate()-(6-i));
    const label=new Intl.DateTimeFormat('en-IN',{weekday:'short'}).format(date);
    return {label,number:Object.keys(state.profile.days[dateKey(date)]?.[track()]||{}).length,today:i===6};
  });
}
function progressPage() {
  const rows=available();
  if (!rows.length) return pageHead('Progress')+trackEmpty();
  const stats=counts(rows);
  const days=recentDays();
  const history=state.profile.tests.filter(item=>item.track===track()).slice(0,6);
  const peak=Math.max(1,...days.map(day=>day.number));
  const weak=weakTopics(rows);
  return pageHead('Progress','Your study activity for '+trackNames[track()]+'.')+
    '<div class="summary-grid"><section class="surface metric"><span>Questions practised</span><strong>'+num(stats.attempted)+'</strong></section>'+
    '<section class="surface metric"><span>Accuracy on scored questions</span><strong>'+(stats.accuracy===null?'—':stats.accuracy+'%')+'</strong></section>'+
    '<section class="surface metric"><span>Study days this week</span><strong>'+days.filter(day=>day.number).length+' / 7</strong></section></div>'+
    '<section class="surface activity-panel"><div class="section-head"><h2>Last seven days</h2><span>Questions practised</span></div>'+
    '<div class="activity-bars">'+days.map(day=>'<div class="activity-day'+(day.today?' today':'')+'"><strong>'+day.number+'</strong>'+
      '<meter min="0" max="'+peak+'" value="'+day.number+'" aria-label="'+h(day.label)+' '+day.number+' questions"></meter><span>'+h(day.label)+'</span></div>').join('')+'</div></section>'+
    '<section class="section"><div class="section-head"><h2>Chapter progress</h2>'+link('Open Question Bank','bank','','','quiet')+'</div>'+
    '<div class="surface chapter-list">'+chapterRows(rows)+'</div></section>'+
    (weak.length?'<section class="section"><div class="section-head"><h2>Revision</h2></div><div class="surface action-row"><p>You have '+num(revisionRows(rows,state.profile,'incorrect').length)+' questions to revisit.</p>'+link('Revise missed questions','revision','','RotateCcw','outline')+'</div></section>':'')+
    (history.length?'<section class="section"><div class="section-head"><h2>Test history</h2></div>'+testHistory(history)+'</section>':'');
}

function media(ids,resources,stem=false) {
  const items=ids.map(id=>[id,resources.figures[id]]).filter(([,fig])=>fig?.path);
  return items.length?'<section class="media-section" aria-label="'+(stem?'Question figure':'Explanation figure')+'"><div class="media-heading">'+
    icon('Image','small')+(stem?'Question figure':'Explanation figure')+'</div><div class="media-grid">'+items.map(([id,fig])=>{
      const cached=state.mediaUrls.get(id);
      return '<figure><button type="button" class="figure-button" data-action="enlarge" data-id="'+h(id)+'" data-stem="'+stem+'" aria-label="Enlarge anatomy figure">'+
      '<img '+(cached?'src="'+h(cached)+'"':'data-protected-figure="'+h(id)+'"')+' alt="'+h(stem?'Reference image for this anatomy question':fig.alt||fig.title)+'">'+
      '</button>'+(stem?'':'<figcaption>'+h(fig.title)+'</figcaption>')+'</figure>';
    }).join('')+'</div></section>':'';
}
function explanation(question,resources) {
  const detail=(title,inner)=>inner?'<details class="explain-detail"><summary>'+h(title)+icon('ChevronDown','small')+'</summary>'+inner+'</details>':'';
  const list=items=>items?.length?'<ul>'+items.map(text=>'<li>'+h(text)+'</li>').join('')+'</ul>':'';
  const refs=question.references.map(id=>resources.references[id]).filter(Boolean);
  return '<section class="surface answer-panel" id="explanation"><div class="answer-title">'+glyph('CircleCheck','green')+'<div><span>'+
    (question.format==='written'?'Model answer':'Correct answer')+'</span><h2>'+h(question.answer)+'</h2></div></div>'+
    '<p class="explanation-text">'+h(question.explanation)+'</p>'+
    media(question.keyFigures,resources)+
    detail('Why the other options differ',question.optionAnalysis.length?'<div class="rationales">'+question.optionAnalysis
      .map(note=>'<div><strong>'+h(note.option_id)+'</strong><p>'+h(note.analysis)+'</p></div>').join('')+'</div>':'')+
    detail('Clinical correlations and learning points',list([...new Set([...question.correlations,...question.learningPoints])]))+
    detail('Textbook notes and references',(question.textbookNotes.length?list(question.textbookNotes.map(item=>item.paraphrase).filter(Boolean)):'')+
      (refs.length?'<ul class="reference-list">'+refs.map(ref=>'<li><strong>'+h(ref.title)+'</strong>'+(ref.section?'<span>'+h(ref.section)+'</span>':'')+'</li>').join('')+'</ul>':''))+
    detail('Exam relevance',question.examTags.length?'<p>'+h(question.classification)+' · '+h(question.examTags.join(' · '))+
      '</p><p class="meta">Practice mappings in the source bank. Academic review is pending.</p>':'')+
    '</section>';
}
function optionRows(question,response,reveal) {
  return question.options.map((option,index)=>{
    const chosen=response?.choice===option.id;
    const correct=reveal&&question.correct.includes(option.id);
    const wrong=reveal&&chosen&&!correct;
    return '<button type="button" data-action="option" data-id="'+h(option.id)+'" class="option'+
      (correct?' correct':wrong?' wrong':chosen?' selected':'')+'" aria-pressed="'+chosen+'"'+(reveal?' disabled':'')+'>'+
      '<span class="option-letter">'+String.fromCharCode(65+index)+'</span><span>'+h(option.text)+'</span>'+
      (correct?icon('Check'):'')+'</button>';
  }).join('');
}
function timerText(s) {
  const seconds=Math.max(0,Math.ceil((s.end-Date.now())/1000));
  return Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0');
}
function showStudy(question,resources) {
  const s=session();
  const row=entry(question.id);
  const ch=chapter(question.chapter);
  const response=s.responses[question.id];
  const written=question.format==='written';
  const exam=s.mode==='exam';
  const reveal=!exam&&Boolean(response?.submitted);
  const finalQuestion=s.index===s.ids.length-1;
  const marked=state.profile.bookmarks.includes(question.id);
  const flag=s.flags.includes(question.id);
  const progress=s.index+1;
  const exitPage=s.origin==='test'?'tests':s.origin==='revision'?'revision':'bank';
  const unavailable=!row.playable;
  const resultLabel=reveal&&typeof response.correct==='boolean'?(response.correct?'Correct':'Marked for review'):'';
  const next=action(finalQuestion?(exam?'Finish test':'See results'):'Next question',finalQuestion?'finish-prompt':'next',
    {glyph:finalQuestion?'Check':'ChevronRight',style:'primary'});
  const mainAction=unavailable||exam?next:reveal?'':action(written?'Reveal model answer':'Check answer','submit-answer',
    {glyph:written?'Eye':'Check',style:'primary',disabled:!written&&!response?.choice});
  const options=unavailable?'<p class="notice warn">This question uses a textbook figure held for private review. You can open it in the private preview.</p>':
    written?'<label class="written-field"><span>Your answer <small>(optional)</small></span><textarea id="written-answer" placeholder="Type your answer here" '+(reveal?'readonly':'')+'>'+h(response?.text||'')+'</textarea></label>':
    '<div class="options" aria-label="Answer options">'+optionRows(question,response,reveal)+'</div>';
  return '<div class="study-wrap"><div class="study-toolbar"><a class="back-link" href="'+href(exitPage,s.origin==='bank'?ch.id:'')+'">'+
    icon('ChevronLeft')+'<span>'+h(ch.title)+'</span></a><div class="study-tools">'+
    (exam?'<span class="timer" aria-label="Time remaining">'+icon('Clock')+'<span id="timer">'+timerText(s)+'</span></span>':'')+
    action('', 'bookmark', {glyph:'Bookmark',style:'icon-button'+(marked?' toggled':''),data:'aria-label="Bookmark question" aria-pressed="'+marked+'"',title:marked?'Remove bookmark':'Bookmark question'})+
    (exam?action('', 'flag', {glyph:'Flag',style:'icon-button'+(flag?' toggled':''),data:'aria-label="Flag for review" aria-pressed="'+flag+'"',title:'Flag for review'}):
      action('', 'report', {glyph:'Flag',style:'icon-button',data:'aria-label="Report question"',title:'Report question'}))+'</div></div>'+
    '<div class="position"><span>Question '+progress+' of '+s.ids.length+'</span>'+(exam?'<span>Timed test</span>':'')+'</div>'+
    '<progress class="position-bar" value="'+progress+'" max="'+s.ids.length+'" aria-label="Question '+progress+' of '+s.ids.length+'"></progress>'+
    '<section class="question-panel surface question-format-'+question.format+'"><div class="question-content"><div class="question-label">'+formatMarker(question.format)+'</div>'+
    '<h1>'+h(question.stem)+'</h1>'+media(question.figures,resources,true)+(!unavailable&&!reveal?'<p class="format-guidance">'+
      h(formatGuidance[question.format])+'</p>':'')+options+'</div>'+
    '<div class="question-actions">'+action('Previous','previous',{glyph:'ChevronLeft',style:'quiet',disabled:s.index===0})+
    '<div class="question-right">'+(!exam&&!reveal&&!unavailable?action('Skip','skip',{style:'quiet'}):'')+mainAction+'</div></div></section>'+
    (exam?'<details class="surface palette"><summary>'+icon('ListChecks')+' Question list <span>'+Object.values(s.responses).filter(r=>r.choice).length+' answered</span></summary>'+
      '<div class="palette-grid">'+s.ids.map((id,index)=>'<button type="button" data-action="jump" data-index="'+index+
        '" aria-label="Question '+(index+1)+(s.responses[id]?.choice?', answered':'')+(s.flags.includes(id)?', flagged':'')+'"'+
        (progress===index+1?' aria-current="true"':'')+(s.responses[id]?.choice?' class="answered"':'')+'>'+(index+1)+(s.flags.includes(id)?'<span class="flag-dot"></span>':'')+'</button>').join('')+'</div>'+
      '<div class="palette-end">'+action('End test','finish-prompt',{style:'outline'})+'</div></details>':'')+
    (reveal?'<div class="reveal-zone">'+(resultLabel?'<p class="outcome '+(response.correct?'right':'miss')+'">'+icon(response.correct?'CircleCheck':'CircleAlert')+' '+resultLabel+'</p>':'')+
      explanation(question,resources)+(written?'<div class="surface action-row recall"><p>How well did you recall the answer?</p>'+
        action('Review again','self',{style:'outline',data:'data-id="no" aria-pressed="'+(response.correct===false)+'"'})+
        action('Got it','self',{style:'outline',data:'data-id="yes" aria-pressed="'+(response.correct===true)+'"'})+'</div>':'')+'</div>':'')+
    (reveal?'<div class="study-bottom">'+next+'</div>':'')+
    (sessionFinishedError?'<p class="notice warn">The results could not be saved. Try finishing the session again.</p>':'')+'</div>';
}
function resultPage() {
  const s=session();
  if (!s?.finished) return pageHead('Session results')+empty('No completed session','Practise questions or take a test to see your results.',link('Start studying','home','','Play','primary'));
  const responses=Object.values(s.responses).filter(r=>r.submitted);
  const corrected=responses.filter(r=>r.correct===true).length;
  const scored=responses.filter(r=>typeof r.correct==='boolean').length;
  return pageHead(s.origin==='test'?'Test results':'Practice complete',s.title,link('Back to Home','home','','House','primary'))+
    '<div class="summary-grid"><section class="surface metric"><span>Answered</span><strong>'+responses.length+' / '+s.ids.length+'</strong></section>'+
    '<section class="surface metric"><span>Correct</span><strong>'+(s.mode==='exam'?corrected+' / '+s.ids.length:scored?corrected+' / '+scored:'—')+'</strong></section>'+
    '<section class="surface metric"><span>To review</span><strong>'+responses.filter(r=>r.correct===false).length+'</strong></section></div>'+
    '<section class="section"><div class="section-head"><h2>Review answers</h2>'+link('Go to Revision','revision','','','quiet')+'</div><div class="surface">'+
    s.ids.map((id,index)=>{
      const q=state.records.get(id);
      const ans=s.responses[id];
      const statusText=!ans?.submitted?'Unanswered':ans.correct===null?'Answered':ans.correct?'Correct':'Incorrect';
      return '<details class="result-item" data-result="'+h(id)+'"><summary><span class="result-index">'+(index+1)+'</span>'+
        '<span>'+h(q?.stem||'Review question')+'</span>'+badge(statusText,ans?.correct===true?'good':ans?.correct===false?'warn':'')+
        icon('ChevronDown','small')+'</summary><div class="result-explanation" id="result-'+h(id)+'"></div></details>';
    }).join('')+'</div></section>';
}
async function loadResult(detail) {
  const id=detail.dataset.result;
  const body=detail.querySelector('.result-explanation');
  if (!detail.open||body.dataset.loaded) return;
  body.innerHTML='<p class="loading">Loading explanation…</p>';
  try {
    const [q,resources]=await Promise.all([getQuestion(id),getResources()]);
    if (!q) throw new Error('Question unavailable.');
    const response=session().responses[id];
    body.innerHTML=(response?.choice?'<p class="result-response">Your answer · '+h(q.options.find(option=>option.id===response.choice)?.text)+'</p>':'')+
      explanation(q,resources);
    body.dataset.loaded='true';
    hydrateFigures(body);
  } catch(error) { body.textContent=error.message; }
}
function creditsPage(resources) {
  const figures=Object.entries(resources.figures).filter(([,fig])=>fig.path);
  const external=(url,label)=>typeof url==='string'&&/^https:\/\//i.test(url)?
    '<a href="'+h(url)+'" target="_blank" rel="noopener noreferrer">'+h(label)+icon('ExternalLink','small')+'</a>':h(label);
  return pageHead('Image credits','Sources and reuse information from the saved Anatomy bank.')+'<div class="surface credits-list">'+figures.map(([id,fig])=>
    '<article><h2>'+h(fig.title)+'</h2><p>'+external(fig.sourceUrl,fig.source||id)+(fig.author?' · '+h(fig.author):'')+'</p>'+
      '<p>'+(fig.license?external(fig.licenseUrl,fig.license):'Private editorial review')+
        (fig.changes?' · '+h(Array.isArray(fig.changes)?fig.changes.join('. '):fig.changes):'')+'</p></article>').join('')+'</div>';
}

function go(page,arg='') {
  const next=href(page,arg);
  if (location.hash===next) return navigate(false);
  location.hash=next;
}
function readRoute() {
  const [raw='',arg='']=location.hash.replace(/^#\/?/,'').split('/');
  const allowed=[...Object.keys(sections),'study','results','credits','start'];
  try { return [allowed.includes(raw)?raw:'home',decodeURIComponent(arg)]; }
  catch { return ['home','']; }
}
function focusMain() {
  document.querySelector('#main')?.focus({preventScroll:true});
}
async function navigate(scroll=true) {
  if (state.access!=='approved'||!state.catalog) return renderAccess();
  const [page,arg]=readRoute();
  if (page==='start') {
    if (session()&&!session().finished) return go('study');
    const rows=quickRows();
    if (rows.length) return begin(rows,{title:chapter(rows[0].chapter)?.title||'Anatomy',origin:'bank'});
    return go('bank');
  }
  if (state.page==='bank'&&page!=='bank' || page==='bank'&&(arg!==state.arg||state.page!=='bank')) {
    state.bankFilter={format:'',topic:'',query:'',limit:20};
  }
  state.page=page;
  state.arg=arg;
  const version=++state.version;
  if (scroll) window.scrollTo(0,0);
  try {
    if (page==='bank') {
      render(bankPage());
      await bankResults();
    } else if (page==='study') {
      await loadStudy(version);
    } else if (page==='results') {
      const current=session();
      if (current?.finished) await Promise.all([...new Set(current.ids.map(id=>entry(id)?.chapter).filter(Boolean))].map(getChapter));
      if (version===state.version) render(resultPage());
    } else if (page==='credits') {
      const resources=await getResources();
      if (version===state.version) render(creditsPage(resources));
    } else {
      renderShellState();
    }
    if (scroll&&version===state.version) focusMain();
  } catch (error) {
    if(version!==state.version) return;
    render(empty('We couldn’t open this screen',error.message,action('Try again','retry',{style:'primary'})));
    if (scroll) focusMain();
  }
}
async function loadStudy(version) {
  const s=session();
  if (!s) {
    render(pageHead('Practice')+empty('Choose questions to start','Browse the Anatomy question bank or set up a test.',link('Question Bank','bank','','BookOpen','primary')));
    return;
  }
  if (s.finished) return go('results');
  if (s.end&&s.end<=Date.now()&&!sessionFinishedError) return finishSession();
  const id=s.ids[s.index];
  const [question,resources]=await Promise.all([getQuestion(id),getResources()]);
  if (version!==state.version||session()?.ids[session().index]!==id) return;
  if (!question) throw new Error('This question is unavailable in the current bank.');
  state.study={question,resources};
  render(showStudy(question,resources));
}
function updateStudy({focus='',answer=false}={}) {
  const study=state.study;
  if (state.page!=='study'||!study||session()?.ids[session().index]!==study.question.id) return;
  render(showStudy(study.question,study.resources));
  if (focus) document.querySelector(focus)?.focus({preventScroll:true});
  if (answer) {
    const box=document.querySelector('#explanation');
    box?.scrollIntoView({block:'start',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});
    box?.setAttribute('tabindex','-1');
    box?.focus({preventScroll:true});
  }
}
function openDialog(title,body,kind='') {
  if (!modal.open) lastFocus=document.activeElement;
  modal.dataset.kind=kind;
  modal.setAttribute('aria-labelledby','dialog-title');
  modal.innerHTML='<div class="dialog-header"><h2 id="dialog-title">'+h(title)+'</h2>'+
    action('','close-dialog',{glyph:'X',style:'icon-button',data:'aria-label="Close dialog"'})+'</div>'+body;
  if (!modal.open) modal.showModal();
}
function closeDialog() { if (modal.open) modal.close(); }
function chooseTrack() {
  openDialog('What are you preparing for?',tracks.map(group=>
    '<section class="track-group"><h3>'+h(group.group)+'</h3><div class="track-options">'+group.options.map(([id,label])=>{
      const count = available({},id).length;
      return '<button type="button" class="track-option'+(id===track()?' current':'')+'" data-action="switch-track" data-id="'+id+'">'+
        '<span><strong>'+h(label)+'</strong><small>'+(count?num(count)+' Anatomy questions':'Questions pending')+'</small></span>'+
        (id===track()?icon('Check'):icon('ChevronRight','small'))+'</button>';
    }).join('')+'</div></section>').join('')+
    '<div class="dialog-footer">'+link('Image credits','credits','','','quiet')+'</div>');
}
function changeTrack(id) {
  if (!Object.hasOwn(trackNames,id)) return;
  state.profile.track=id;
  state.test.chapter='';
  state.test.difficulty='';
  state.test.source='';
  state.bankFilter={format:'',topic:'',query:'',limit:20};
  sessionFinishedError=false;
  closeDialog();
  persist();
  go('home');
}
function begin(rows,settings = {}) {
  if (!rows.length) return;
  const existing=session();
  const launch=()=>{
    const active=newSession(track(),rows,settings);
    if (!active) return;
    state.profile.sessions[track()]=active;
    sessionFinishedError=false;
    persist();
    go('study');
  };
  if (existing&&!existing.finished) {
    const desired=settings.start;
    if (existing.origin===settings.origin&&existing.ids[existing.index]===desired) return go('study');
    state.pendingSession=launch;
    openDialog('Start a new session?','<p class="dialog-copy">Starting a new set replaces the active session for this track. Answers already submitted stay in your progress.</p><div class="dialog-footer">'+
      action('Resume current session','resume',{style:'outline'})+action('Start new set','start-pending',{style:'primary'})+'</div>','begin');
    return;
  }
  launch();
}
function markRecent(s,q) {
  (state.profile.recent[s.track] ??= {})[q.chapter]=Date.now();
}
function move(index) {
  const s=session();
  if (!s||s.finished||index<0||index>=s.ids.length) return;
  s.index=index;
  persist();
  window.scrollTo(0,0);
  return navigate();
}
function selectOption(id) {
  const s=session(), q=state.study?.question;
  if (!s||!q||s.finished||s.responses[q.id]?.submitted||!q.options.some(option=>option.id===id)) return;
  s.responses[q.id]={choice:id,submitted:false};
  persist();
  updateStudy({focus:'[data-action="option"][data-id="'+CSS.escape(id)+'"]'});
}
function tutorSubmit() {
  const s=session(), q=state.study?.question;
  if (!s||!q||s.finished||s.mode!=='tutor'||!entry(q.id).playable) return;
  const response=s.responses[q.id]||{};
  if (response.submitted||q.format!=='written'&&!response.choice) return;
  response.submitted=true;
  response.correct=q.format==='written'?null:scoreQuestion(q,response.choice);
  s.responses[q.id]=response;
  recordAttempt(state.profile,s.track,q.id,response.correct);
  markRecent(s,q);
  persist();
  updateStudy({answer:true});
}
function selfMark(id) {
  const s=session(),q=state.study?.question;
  const response=s?.responses[q?.id];
  if (!response?.submitted||q.format!=='written') return;
  response.correct=id==='yes';
  setOutcome(state.profile,s.track,q.id,response.correct);
  persist();
  updateStudy({focus:'[data-action="self"][data-id="'+id+'"]'});
}
function finishPrompt() {
  const s=session();
  if (!s||s.finished) return;
  if (s.mode!=='exam') return finishSession();
  const remaining=s.ids.length-Object.values(s.responses).filter(r=>r.choice).length;
  openDialog('Finish your test?','<p class="dialog-copy">'+(remaining?remaining+' '+(remaining===1?'question is':'questions are')+' unanswered.':'Every question has an answer.')+
    ' Your answers and explanations will appear after you submit.</p><div class="dialog-footer">'+
    action('Keep studying','close-dialog',{style:'outline'})+action('Submit test','finish',{style:'primary'})+'</div>','finish');
}
async function finishSession() {
  const s=session();
  if (!s||s.finished||state.busy) return;
  state.busy=true;
  const originalTrack=track();
  closeDialog();
  try {
    if (s.mode==='exam') {
      await Promise.all([...new Set(s.ids.map(id=>entry(id).chapter))].map(getChapter));
      for (const id of s.ids) {
        const response=s.responses[id];
        if (!response?.choice||response.submitted) continue;
        const q=state.records.get(id);
        response.correct=scoreQuestion(q,response.choice);
        response.submitted=true;
        recordAttempt(state.profile,s.track,id,response.correct);
        markRecent(s,q);
      }
    }
    s.finished=true;
    if (s.origin==='test') {
      const correct=Object.values(s.responses).filter(r=>r.correct===true).length;
      state.profile.tests.unshift({track:s.track,title:s.title,total:s.ids.length,correct,ended:Date.now()});
      state.profile.tests=state.profile.tests.slice(0,60);
    }
    sessionFinishedError=false;
    persist();
    if (originalTrack===track()&&state.page==='study') go('results');
  } catch (error) {
    sessionFinishedError=true;
    status(error.message);
    if (originalTrack===track()) updateStudy();
  } finally { state.busy=false; }
}
function reportDialog() {
  const q=state.study?.question;
  if (!q) return;
  openDialog('Report a question','<form id="report-form"><p class="dialog-copy">Save a review note on this device.</p>'+
    '<label class="written-field"><span>What should be checked?</span><textarea name="note" required maxlength="1200" rows="4"></textarea></label>'+
    '<div class="dialog-footer"><button class="button primary" type="submit">'+icon('MessageSquare')+' Save review note</button></div></form>','report');
}
function shuffleRows(rows) {
  const copy=[...rows];
  for (let index=copy.length-1;index>0;index--) {
    const target=Math.floor(Math.random()*(index+1));
    [copy[index],copy[target]]=[copy[target],copy[index]];
  }
  return copy;
}
function handleAction(button) {
  const actionName=button.dataset.action,id=button.dataset.id;
  const s=session();
  const question=state.study?.question;
  switch(actionName) {
    case 'choose-track': return chooseTrack();
    case 'switch-track': return changeTrack(id);
    case 'close-dialog': return closeDialog();
    case 'account': return accountDialog();
    case 'refresh-access': return refreshAccess(true);
    case 'sign-out': return signOut();
    case 'copy-guest': return copyGuestProgress();
    case 'theme':
      state.profile.theme=state.profile.theme==='dark'?'light':'dark';
      setTheme();
      persist();
      return navigate(false);
    case 'resume':
      closeDialog();
      return go('study');
    case 'quick-start': {
      const rows=quickRows();
      return begin(rows,{title:chapter(rows[0]?.chapter)?.title||'Anatomy',origin:'bank'});
    }
    case 'chapter-start': {
      const filters=state.page==='bank'?{topic:state.bankFilter.topic,format:state.bankFilter.format}:{};
      const rows=orderPractice(available({chapter:id,playable:true,...filters}),state.profile);
      if (s&&!s.finished&&s.origin==='bank'&&s.title===chapter(id)?.title&&s.ids.length===rows.length&&s.ids.every(q=>rows.some(row=>row.id===q))) return go('study');
      return begin(rows,{title:chapter(id)?.title,origin:'bank'});
    }
    case 'format':
      state.bankFilter.format=id;
      state.bankFilter.limit=20;
      button.parentElement.querySelectorAll('button').forEach(item=>item.setAttribute('aria-pressed',String(item===button)));
      return bankResults();
    case 'search-again': return bankResults();
    case 'more':
      state.bankFilter.limit+=20;
      return bankResults();
    case 'open-question': {
      const row=entry(id);
      const visible=state.visibleRows||[];
      const rows=row.playable?visible.filter(item=>item.playable):[row];
      return begin(rows.some(item=>item.id===id)?rows:[row],{start:id,title:chapter(row.chapter).title,origin:'bank'});
    }
    case 'start-pending': {
      const launch=state.pendingSession;
      state.pendingSession=null;
      closeDialog();
      return launch?.();
    }
    case 'revision-start':
      return begin(revisionRows(available({playable:true}),state.profile,id).slice(0,40),{title:revisions[id][0],origin:'revision'});
    case 'weak-start':
      return begin(revisionRows(available({topic:id,playable:true}),state.profile,'incorrect'),{title:'Topics to revisit',origin:'revision'});
    case 'option': return selectOption(id);
    case 'submit-answer': return tutorSubmit();
    case 'self': return selfMark(id);
    case 'previous': return move(s.index-1);
    case 'jump': return move(Number(button.dataset.index));
    case 'skip':
    case 'next': return s.index<s.ids.length-1?move(s.index+1):finishPrompt();
    case 'finish-prompt': return finishPrompt();
    case 'finish': return finishSession();
    case 'bookmark':
      toggle(state.profile.bookmarks,question.id);
      persist();
      status(state.profile.bookmarks.includes(question.id)?'Question bookmarked.':'Bookmark removed.');
      return updateStudy({focus:'[data-action="bookmark"]'});
    case 'flag':
      toggle(s.flags,question.id);
      persist();
      return updateStudy({focus:'[data-action="flag"]'});
    case 'report': return reportDialog();
    case 'enlarge': {
      const figure=state.assetData?.figures[id];
      if (!figure?.path) return;
      const before=button.dataset.stem==='true';
      return figureUrl(id).then(image=>{
        if(state.access!=='approved') return;
        openDialog(before?'Anatomy figure':figure.title,'<div class="figure-modal"><img src="'+h(image)+
          '" alt="'+h(before?'Enlarged reference image for this question':figure.alt)+'"></div>','figure');
      }).catch(()=>status('This figure could not be loaded.'));
    }
    case 'retry': return navigate(false);
  }
}
function submitForm(event) {
  const form=event.target;
  if (form.id==='test-form') {
    event.preventDefault();
    const rows=shuffleRows(eligibleTest()).slice(0,Number(state.test.quantity));
    const mode=state.test.mode;
    return begin(rows,{mode,duration:mode==='exam'?Number(state.test.duration):0,origin:'test',title:chapter(state.test.chapter)?.title||'Anatomy custom test'});
  }
  if (form.id==='report-form') {
    event.preventDefault();
    const note=new FormData(form).get('note').trim();
    if (!note) return;
    state.profile.reports.push({id:state.study.question.id,note,created:Date.now()});
    persist();
    closeDialog();
    status('Review note saved on this device.');
    const notice=document.createElement('p');
    notice.className='notice study-notice';
    notice.setAttribute('role','status');
    notice.textContent='Review note saved on this device.';
    document.querySelector('.question-panel')?.after(notice);
  }
}
function handleChange(target) {
  if (target.dataset.filter==='topic') {
    state.bankFilter.topic=target.value;
    state.bankFilter.limit=20;
    return bankResults();
  }
  if (target.form?.id==='test-form') {
    const name=target.name;
    state.test.advanced=Boolean(target.form.querySelector('.advanced').open);
    state.test[name]=target.value;
    render(testsPage());
    document.querySelector('#test-form [name="'+CSS.escape(name)+'"]')?.focus({preventScroll:true});
  }
}

document.addEventListener('click', event=>{
  if(event.target.closest('.skip-link')) {
    event.preventDefault();
    focusMain();
    return;
  }
  const locked=event.target.closest('[data-access-page]');
  if (locked&&!event.metaKey&&!event.ctrlKey&&!event.shiftKey&&!event.altKey) {
    event.preventDefault();
    openAccessDialog(locked.dataset.accessPage);
    return;
  }
  const button=event.target.closest('[data-action]');
  if (button) handleAction(button);
  if (event.target.closest('dialog a[href^="#"]')) closeDialog();
});
modal.addEventListener('close',()=>{ if(lastFocus?.isConnected) lastFocus.focus({preventScroll:true}); });
document.addEventListener('input',event=>{
  if (event.target.id==='bank-search') {
    state.bankFilter.query=event.target.value;
    state.bankFilter.limit=20;
    clearTimeout(searchTimer);
    searchTimer=setTimeout(bankResults,120);
  }
  if (event.target.id==='written-answer') {
    const s=session(), q=state.study?.question;
    if (!s||!q||s.responses[q.id]?.submitted) return;
    (s.responses[q.id] ??= {}).text=event.target.value;
    persist();
  }
});
document.addEventListener('change',event=>handleChange(event.target));
document.addEventListener('submit',submitForm);
document.addEventListener('toggle',event=>{
  if(event.target.matches?.('details[data-result]')) loadResult(event.target);
},true);
document.addEventListener('keydown',event=>{
  if (state.page!=='study'||modal.open||event.target.closest('input,textarea,select,button,summary')||event.metaKey||event.ctrlKey) return;
  const s=session(),q=state.study?.question;
  if (!s||!q) return;
  if (/^[1-9]$/.test(event.key)) {
    const choice=q.options[Number(event.key)-1];
    if (choice) { event.preventDefault(); selectOption(choice.id); }
  } else if (event.key==='ArrowLeft') {
    event.preventDefault(); move(s.index-1);
  } else if (event.key==='ArrowRight'&&(s.mode==='exam'||s.responses[q.id]?.submitted)) {
    event.preventDefault(); if(s.index<s.ids.length-1) move(s.index+1);
  }
});
window.addEventListener('hashchange',()=>{ if(state.catalog) navigate(); });
setInterval(()=>{
  const s=session();
  if(!s?.end||s.finished||state.page!=='study') return;
  const timer=document.querySelector('#timer');
  if(timer) timer.textContent=timerText(s);
  if(s.end<=Date.now()&&!sessionFinishedError) finishSession();
},500);

function accountDialog() {
  if (!state.account) return;
  let guestCopy=false;
  try {
    guestCopy=!localStorage.getItem(profileKey(state.account))&&Boolean(localStorage.getItem(guestStorageKey));
  } catch {}
  openDialog('Your account','<p class="dialog-copy">'+h(state.account.email||'Signed in')+'</p>'+
    '<p class="dialog-copy">Your study progress is saved in this browser.</p>'+
    '<div class="dialog-footer">'+(guestCopy?action('Copy earlier study progress','copy-guest',{style:'outline'}):'')+
    action('Sign out','sign-out',{style:'outline'})+'</div>','account');
}

function clearStudyData() {
  contentGeneration++;
  for(const objectUrl of state.mediaUrls.values()) URL.revokeObjectURL(objectUrl);
  state.mediaUrls.clear();
  state.mediaRequests.clear();
  state.records.clear();
  state.chapters.clear();
  state.resources=null;
  state.assetData=null;
  state.catalog=null;
  state.study=null;
  state.search=null;
  state.visibleRows=[];
  state.version++;
  sessionFinishedError=false;
  closeDialog();
}

function accessPrompt(page) {
  const address=page?'next='+encodeURIComponent(page):'';
  const signIn='<a class="button primary" href="./auth.html'+(address?'?'+address:'')+'">Sign in</a>';
  const signUp='<a class="button outline" href="./auth.html?mode=signup'+(address?'&amp;'+address:'')+'">Create account</a>';
  const check=action('Check access','refresh-access',{style:'primary'});
  if (state.access==='error') return ['Couldn’t check your access','Try again to check your MedQBank approval status.',check];
  if (!state.account) return ['Unlock your study workspace','Create an account or sign in. Your study tools open after approval.',signIn+signUp];
  if (state.access==='pending') return ['Awaiting approval','Your account is ready for review. You can start studying as soon as access is approved.',check];
  if (state.access==='blocked') return ['Access on hold','Contact MedQBank to request a review of your access.',check];
  if (state.access==='approved') return ['Opening your study workspace','Your account is approved.',''];
  return ['Checking your access','We’re checking the approval status of your account.',''];
}

function renderAccess() {
  const [title,description,controls]=accessPrompt();
  app.innerHTML=shell(pageHead('Study workspace')+
    '<section class="preview-access" aria-labelledby="preview-status">'+glyph(state.access==='pending'?'Clock':'BookOpen','blue')+
    '<div><h2 id="preview-status">'+h(title)+'</h2><p>'+h(description)+'</p></div>'+
    '<div class="preview-actions">'+controls+'</div></section>'+publicStudy,true);
}

function openAccessDialog(page) {
  if (!Object.hasOwn(sections,page)||page==='home') return;
  const [accessTitle,description,controls]=accessPrompt(page);
  const title=state.account?accessTitle:'Sign in to open '+sections[page][0];
  if (state.account) history.replaceState(null,'',href(page));
  openDialog(title,'<p class="dialog-copy">'+h(description)+'</p>'+
    '<div class="dialog-footer">'+controls+'</div>','access-preview');
}

async function applyAccess(user,force=false) {
  const sequence=++accessSequence;
  const changed=(state.account?.id||null)!==(user?.id||null);
  if (changed) {
    clearStudyData();
    state.account=user;
    state.access=user?'checking':'signed-out';
    readProfile();
    setTheme();
    renderAccess();
  }
  if (!user) {
    if (!changed&&state.access!=='signed-out') {
      state.access='signed-out';
      renderAccess();
    }
    return;
  }
  try {
    const {data,error}=await state.client.rpc('medqbank_my_access').single();
    if (sequence!==accessSequence) return;
    if (error||!data) throw new Error('Access status is unavailable.');
    const prior=state.access;
    const next=['approved','pending','blocked'].includes(data.status)?data.status:'pending';
    if (next!=='approved') {
      if (state.catalog) clearStudyData();
      state.access=next;
      if (next!==prior||force) renderAccess();
      if (force&&next==='pending') status('Your approval is still pending.');
      return;
    }
    state.access='approved';
    if (state.catalog) {
      if (prior!==next) await navigate(false);
      return;
    }
    if (modal.dataset.kind==='access-preview') closeDialog();
    renderAccess();
    const loaded=await dataFile('catalog');
    if(sequence!==accessSequence) return;
    const entries=loaded.entries.map(unpack);
    state.catalog={...loaded,entries,byId:new Map(entries.map(row=>[row.id,row]))};
    await navigate();
  } catch {
    if(sequence!==accessSequence) return;
    clearStudyData();
    state.access='error';
    renderAccess();
  }
}

async function refreshAccess(force=false) {
  if (force&&modal.dataset.kind==='access-preview') closeDialog();
  if (!state.client) return startAccountSession();
  if (force&&state.account&&state.access!=='approved') {
    state.access='checking';
    renderAccess();
  }
  try {
    const result=await state.client.auth.getSession();
    if(result.error) throw result.error;
    await applyAccess(result.data.session?.user||null,force);
  } catch {
    clearStudyData();
    state.access='error';
    renderAccess();
  }
}

async function startAccountSession() {
  if (!authConfigured) {
    state.access='error';
    renderAccess();
    return;
  }
  try {
    const client=await authClient();
    if (state.client) return refreshAccess();
    state.client=client;
    client.auth.onAuthStateChange((event,value)=>{
      if (['INITIAL_SESSION','SIGNED_IN','SIGNED_OUT','TOKEN_REFRESHED'].includes(event)) {
        setTimeout(()=>void applyAccess(value?.user||null),0);
      }
    });
  } catch {
    state.access='error';
    renderAccess();
  }
}

async function signOut() {
  try {
    const {error}=await state.client.auth.signOut({scope:'local'});
    if (error) throw error;
    await applyAccess(null);
    status('Signed out.');
  } catch {
    status('Sign-out could not be completed. Please try again.');
  }
}

function copyGuestProgress() {
  if (!state.account||state.access!=='approved') return;
  try {
    if (localStorage.getItem(profileKey(state.account))) return;
    const guest=JSON.parse(localStorage.getItem(guestStorageKey));
    if (!guest||!Object.hasOwn(trackNames,guest.track)) return;
    state.profile={...blankProfile(),...guest};
    persist();
    setTheme();
    closeDialog();
    status('Guest progress copied on this browser.');
    void navigate(false);
  } catch {
    status('Guest progress could not be copied.');
  }
}

async function init() {
  readProfile();
  setTheme();
  renderAccess();
  await startAccountSession();
}
document.addEventListener('visibilitychange',()=>{
  if(document.visibilityState==='visible'&&state.account) void refreshAccess();
});
setInterval(()=>{
  if(document.visibilityState==='visible'&&state.account) void refreshAccess();
},45000);
init();
