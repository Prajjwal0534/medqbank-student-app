export const tracks = [
  { group: 'MBBS', options: [['first','First Professional'],['second','Second Professional'],['third','Third Professional'],['final','Final Professional']] },
  { group: 'Indian exams', options: [['neet-pg','NEET PG'],['ini-cet','INI-CET'],['fmge','FMGE']] },
  { group: 'USMLE', options: [['step-1','Step 1'],['step-2','Step 2 CK']] },
  { group: 'UK exams', options: [['plab-1','PLAB 1'],['ukmla','UKMLA AKT']] }
];

export const trackNames = Object.fromEntries(tracks.flatMap(({group,options}) =>
  options.map(([id,name]) => [id,group === 'MBBS' || group === 'USMLE' ? group + ' · ' + name : name])
));

export const formatNames = { mcq: 'Text MCQ', image: 'Image MCQ', written: 'Short answer' };

export function blankProfile() {
  return { track:'first', theme:'system', attempts:{}, days:{}, bookmarks:[], sessions:{}, tests:[], reports:[], recent:{} };
}

export function unpack(tuple) {
  const [id,chapter,topic,format,difficulty,tracks,playable] = tuple;
  return {id,chapter,topic,format,difficulty,tracks,playable};
}

export function dateKey(date = new Date()) {
  return [date.getFullYear(),String(date.getMonth()+1).padStart(2,'0'),String(date.getDate()).padStart(2,'0')].join('-');
}

export function attemptFor(profile, id, track = profile.track) {
  return profile.attempts[track]?.[id];
}

export function recordAttempt(profile, track, id, outcome, now = Date.now()) {
  const attempts = (profile.attempts[track] ??= {});
  attempts[id] = { count:(attempts[id]?.count || 0)+1, correct:outcome, at:now };
  const day = (profile.days[dateKey(new Date(now))] ??= {});
  (day[track] ??= {})[id] = true;
}

export function setOutcome(profile, track, id, outcome) {
  const attempt = attemptFor(profile,id,track);
  if (attempt) attempt.correct = outcome;
}

export function rowsFor(catalog, track, filters = {}) {
  return catalog.entries.filter(row =>
    row.tracks.includes(track) &&
    (!filters.chapter || row.chapter === filters.chapter) &&
    (!filters.topic || row.topic === filters.topic) &&
    (!filters.format || row.format === filters.format) &&
    (!filters.difficulty || row.difficulty === filters.difficulty) &&
    (!filters.playable || row.playable)
  );
}

export function orderPractice(rows, profile, track = profile.track) {
  const untouched = [], attempted = [];
  rows.forEach(row => (attemptFor(profile,row.id,track) ? attempted : untouched).push(row));
  return [...untouched,...attempted];
}

export function revisionRows(rows, profile, list) {
  return rows.filter(row => {
    const attempt = attemptFor(profile,row.id);
    if (list === 'bookmarks') return profile.bookmarks.includes(row.id);
    if (list === 'incorrect') return attempt?.correct === false;
    if (list === 'attempted') return Boolean(attempt);
    if (list === 'unanswered') return !attempt;
    if (list === 'due') return attempt && Date.now() - attempt.at >= (attempt.correct === false ? 1 : 7) * 86400000;
    return true;
  });
}

export function statsFor(profile, rows) {
  const results = rows.map(row=>attemptFor(profile,row.id)).filter(Boolean);
  const scored = results.filter(value=>typeof value.correct === 'boolean');
  const correct = scored.filter(value=>value.correct).length;
  return {attempted:results.length,scored:scored.length,correct,accuracy:scored.length ? Math.round(correct/scored.length*100) : null};
}

export function newSession(track, items, settings = {}, now = Date.now()) {
  const ids = items.map(row=>row.id);
  if (!ids.length) return null;
  const index = settings.start ? Math.max(0,ids.indexOf(settings.start)) : 0;
  return {
    track, ids, index, origin:settings.origin || 'bank', title:settings.title || 'Practice',
    mode:settings.mode || 'tutor', duration:Number(settings.duration)||0,
    end:settings.duration ? now + Number(settings.duration)*60000 : 0,
    started:now, responses:{}, flags:[], finished:false
  };
}

export function scoreQuestion(question, choice) {
  return question.correct.includes(choice);
}

export function toggle(items, value) {
  const index = items.indexOf(value);
  if (index === -1) items.push(value);
  else items.splice(index,1);
}
