function islandDateParts(k) {
  const day = Math.floor(k / 4);
  return [Math.floor(day / 360) + 1, Math.floor(day / 30) % 12 + 1, day % 30 + 1];
}

function islandDate(k) {
  const [year, month, day] = islandDateParts(k);
  return `岛历 ${year} 年 ${String(month).padStart(2, "0")} 月 ${String(day).padStart(2, "0")} 日`;
}

let journalRows = [], currentLog = null, selectedLog = null;
const logPageSize = 20;
// Keep priority and labels in sync with journal_index.category_of.
const logCategoryRules = [
  ["节庆节气", /^(节日|节气|节庆|第 *[0-9]+ *轮 *· *入)/],
  ["天象", /^(天象|流星|彗星|极光|日晕|月晕|[日月](偏|全|环)?食|半影月食|雨后彩虹|雨后双虹|太阳雨中[彩双]虹)/],
  ["小镇", /^(东侧岛|东岛)?[ ·：]*(小镇|镇务|镇上|集市|市集|镇民)/],
  ["生态", /^(东侧岛|东岛)?[ ·：]*(生态|生境|湿地|红树林)|^岛上有 .*棵树，.*只海鸥|蓝眼泪/],
  ["气象灾害", /^(气象|灾害|天气|岛上天气|海面阵风|岛上覆雪|积雪融尽|枝头结出冰柱|冰柱消融|台风|龙卷风|暴雨|暴雪|雷暴|海啸|地震|风暴潮|强风掀开|阵风扯落|大浪冲断|海水倒灌|冰雹打坏|强风吹倒|霜冻损伤|干旱枯死|积水淹死|阵风折断)/],
  ["人物", /^(往来|人物|居民|访客|岛民|守塔人|渔民|游客)|守塔人将/],
  ["建设", /^建设|木屋|风旗|码头落成|竣工|新建|修建|修缮/],
  ["动物", /^动物|海鸥|海豹|海豚|海龟|水獭|螃蟹|白鹭|蝴蝶|萤火虫|头鲸|鲸鱼|麻雀|斑鸠|蛎鹬|候鸟/],
  ["植物", /^植物|棵树|棵幼树|林木|林间|林地|种子|朵花|花期|花丛|枫叶|树苗/],
  ["航行", /^航行|帆船|渔船|轮船|游艇|快艇|浮标|航船|船只|驶入海湾/],
  ["小镇", /^(东侧岛|东岛).*小镇/],
  ["生态", /^(东侧岛|东岛).*生态/],
];
function logCategoryOf(body) {
  const prefix = body.split(" · ", 1)[0];
  if (prefix === "其他" || logCategoryRules.some(([label]) => label === prefix)) return prefix;
  return logCategoryRules.find(([, pattern]) => pattern.test(body))?.[0] ?? "其他";
}
const selectedLogPlace = () => byId("logPlace").value || "all";
const selectedCategory = () => byId("logCategory").value;
const logFields = [["year", "logYear", "年"], ["month", "logMonth", "月"], ["day", "logDay", "日"]];
const logState = {page: 1, pages: 0, initialized: false, remote: false, request: null, local: [], older: null,
                  newer: null, refresh: false, years: null, composing: false, debounce: null, editing: false,
                  retry: null};
const logTick = minute => Math.round(minute * data.speed);
const logQuery = () => byId("logQuery").value.trim();
// SQLite's built-in lower() folds ASCII letters only.
const foldLog = value => value.replace(/[A-Z]/g, letter => letter.toLowerCase());
const logBusy = () => !!logState.request || logState.composing || logState.debounce != null;

function markJournal(m) {
  // An event between stored frames may seek to the preceding frame.
  if (selectedLog && selectedLog.frame !== m) selectedLog = null;
  const watch=typeof reel!=="undefined" && reel;
  const active = watch ? (watch.note ? journalRows.find(row=>logTick(row.minute)===watch.cue && row.content===watch.note)
      : journalRows.find(row=>logTick(row.minute)>=watch.day*4 && logTick(row.minute)<=watch.tick))
    : selectedLog?.row ?? journalRows.find(row => row.minute <= m);
  if (active === currentLog) return;
  currentLog?.button.setAttribute("aria-current", "false");
  active?.button.setAttribute("aria-current", "true");
  currentLog = active;
}

// Filter domains differ from the existing replay camera names.
function logPlaceOf(body, category=logCategoryOf(body)) {
  if(body.startsWith("往来 · "))return body.includes("到西礁")?"west":body.includes("到东湾镇")?"east":"main";
  if (category === "天象" || category === "节庆节气") return "sky";
  if (category === "小镇" || /东湾|东侧岛|东岛|诊所|鱼市棚|粮仓附楼/.test(body)) return "east";
  if (body.includes("西礁")) return "west";
  if (category === "航行" || (category !== "人物" && /游艇|渔船|轮船|快艇|帆船|航船|船只|浮标/.test(body))) return "sea";
  return "main";
}
function placeForNote(content="") {
  if(content.startsWith("往来 · "))return "all";
  const domain = logPlaceOf(content);
  if (domain === "sea") return "all";
  return domain === "sky" ? "main" : domain;
}
function jumpToMinute(minute, row, place) {
  if(data.dailyFrames && typeof replayDates==="function"){
    const cue=logTick(minute),day=Math.floor(cue/4);
    return replayDates(day,day,{cue,note:row?.content,place,focus:true});
  }
  place??=placeForNote(row?.content);
  const crossing = data.vessels?.some(v => v.at === logTick(minute));
  if(place==="all" && (!crossing || !(logTick(minute)>=data.harborFrom)))place="main";
  if(typeof choosePlace==="function")choosePlace(place);
  const target = seconds(minute);
  let i = data.frames.findIndex(f => seconds(f[0]) >= target);
  if (i < 0) i = latestIndex();
  else if (i > 0 && target - seconds(data.frames[i - 1][0]) < seconds(data.frames[i][0]) - target) i--;
  selectedLog = row ? {row, frame: data.frames[i][0]} : null;
  seek(i, crossing || place==="east" || place==="west");
}

function jumpFromURL() {
  if (!location.search) return;
  const value = new URLSearchParams(location.search).get("minute");
  if (!value?.trim()) return;
  const minute = Number(value);
  if (!Number.isFinite(minute) || minute < 0) return;
  const query=new URLSearchParams(location.search), place=query.get("island"), note=query.get("note");
  if (!live) {
    const position = logState.local.findIndex(([m,body]) => seconds(m) === seconds(minute) && (!note || body === note));
    if (position >= logPageSize) localPage(Math.floor(position / logPageSize) + 1, false);
  }
  jumpToMinute(minute, journalRows.find(row => seconds(row.minute) === seconds(minute) && (!note||row.content===note))
    ??(note?{content:note}:null),place||undefined);
}

function drawJournal(records, preserve) {
  const list = byId("events");
  const top = preserve ? list.scrollTop : 0;
  let anchor, offset;
  if (top > 0) {
    const edge = list.getBoundingClientRect().top;
    anchor = journalRows.find(row => row.button.getBoundingClientRect().bottom > edge);
    if (anchor) offset = anchor.button.getBoundingClientRect().top - edge;
  }
  const focused = journalRows.find(row => row.button === document.activeElement);
  const selection = selectedLog;
  selectedLog = null;
  currentLog = null;
  let priorDay, focusTarget, anchorTarget;
  const same = (old, minute, content) => old && old.minute === minute && old.content === content;
  journalRows = records.map(([minute, content, dayIndex]) => {
    const li = document.createElement("li"), button = document.createElement("button");
    const time = document.createElement("time"), note = document.createElement("span");
    const row = {minute, content, li, button};
    const day = islandDate(logTick(minute));
    if (day !== priorDay) li.dataset.islandDate = day;
    priorDay = day;
    const bj = stamp(minute);
    time.dateTime = bj.replace(" ", "T") + "+08:00";
    time.textContent = `北京时间 ${bj}`;
    note.textContent = content;
    const category = logCategoryOf(content);
    // Some notes already carry the full category in their original text.
    const tagged = content.startsWith(category + " · ");
    if (!tagged) note.dataset.category = category;
    button.setAttribute("aria-label", `${day}，${time.textContent}，${tagged ? "" : category + "，"}${content}`);
    button.append(time, note);
    button.title="从当天开始回放";
    button.onclick = () => {
      if (!data.dailyFrames && live && minute < data.frames[0][0]) {
        const place=placeForNote(content);
        const volume=dayIndex ?? clockVolumeAt(logTick(minute),dateHome());
        location.href = `/day/${volume}?minute=${minute}`+(place==="main"?"":`&island=${place}`)+`&note=${encodeURIComponent(content)}`;
      } else jumpToMinute(minute, row);
    };
    li.append(button);
    if (same(anchor, minute, content)) anchorTarget = button;
    if (same(focused, minute, content)) focusTarget = button;
    if (same(selection?.row, minute, content)) selectedLog = {row, frame: selection.frame};
    return row;
  });
  list.replaceChildren();
  list.append(...journalRows.map(row => row.li));
  if (!journalRows.length) {
    const empty = document.createElement("li");
    empty.className = "logEmpty";
    empty.setAttribute("role", "status");
    empty.textContent = "没有符合条件的记录";
    list.append(empty);
  }
  if (anchorTarget) {
    list.scrollTop += anchorTarget.getBoundingClientRect().top - list.getBoundingClientRect().top - offset;
  } else if (top > 0) {
    list.scrollTop = anchor ? list.scrollHeight : top;
  } else list.scrollTop = 0;
  focusTarget?.focus({preventScroll: true});
  markJournal(data.frames[index][0]);
}

function logOptions(field, first, last) {
  const [, id, unit] = logFields[field];
  const select = byId(id), range = `${first}-${last}`;
  if (select.dataset.range === range) return;
  select.dataset.range = range;
  const selected = select.value;
  select.replaceChildren();
  function add(value, label) {
    const option = document.createElement("option");
    option.value = value;
    option.textContent = label;
    select.append(option);
  }
  add("", unit);
  for (let i = 0; i <= last - first; i++) {
    const n = field === 0 ? last - i : first + i;
    add(String(n), `${n}${unit}`);
  }
  select.value = selected || "";
}

function logControls() {
  const busy = logBusy();
  byId("logPrev").disabled = busy || !logState.newer;
  byId("logNext").disabled = busy || !logState.older;
  byId("logFirst").disabled = busy || logState.page === 1;
  byId("logClear").disabled = selectedLogPlace() === "all" && !selectedCategory() && !byId("logQuery").value && !logFields.some(([, id]) => byId(id).value);
  text("logFirst", `第 ${logState.page} 页`);
  byId("logFirst").setAttribute("aria-label", `回到首页，当前第 ${logState.page} 页`);
  const input = byId("logPage");
  input.max = String(logState.pages || 1);
  input.disabled = logState.pages < 2;
  byId("logGo").disabled = busy || input.disabled;
  text("logTotal", `/ ${logState.pages}`);
  byId("events").setAttribute("aria-busy", String(busy));
}

function logPosition(page, total, preserve) {
  logState.page = page;
  logState.pages = Math.ceil(total / logPageSize);
  const input = byId("logPage");
  if (!preserve || !logState.editing || logState.pages < 2) {
    input.value = total ? String(page) : "";
    logState.editing = false;
  }
  text("count", `${total} 条`);
}

function jumpLogPage() {
  if (logBusy() || logState.pages < 2) return;
  const input = byId("logPage");
  const target = /^-?\d+$/.test(input.value) ? Number(input.value) : logState.page;
  const page = Math.min(logState.pages, Math.max(1, target));
  input.value = String(page);
  logState.editing = false;
  if (page === logState.page) return;
  if (page === 1) return firstLogPage(false);
  return logState.remote
    ? loadJournal(page, {page, snapshot: logState.newer || logState.older}, false)
    : localPage(page, false);
}

function localPage(page, preserve) {
  clearLogRetry();
  const start = (page - 1) * logPageSize;
  logPosition(page, logState.local.length, preserve);
  logState.remote = false;
  logState.newer = start > 0;
  logState.older = start + logPageSize < logState.local.length;
  drawJournal(logState.local.slice(start, start + logPageSize), preserve);
  logControls();
}

function clearLogRetry() {
  clearTimeout(logState.retry?.timer);
  logState.retry = null;
}

function retryJournalOnData() {
  const pending = logState.retry;
  if (pending?.onData && !logBusy()) return pending.run("data");
}

async function loadJournal(page, cursor, preserve, attempt = "initial") {
  clearLogRetry();
  logState.request?.abort();
  const request = new AbortController();
  logState.request = request;
  logControls();
  const params = new URLSearchParams(cursor);
  params.set("view","calendar");
  if (selectedLogPlace() !== "all") params.set("place", selectedLogPlace());
  if (selectedCategory()) params.set("category", selectedCategory());
  const term = logQuery();
  if (term) params.set("q", term);
  for (const [key, id] of logFields) {
    const value = byId(id).value;
    if (value) params.set(key, value);
  }
  const timeout = setTimeout(() => request.abort(), 8000);
  let transient = true;
  try {
    const response = await fetch(`/journal?${params}`, {signal: request.signal, cache: "no-store"});
    transient = response.status !== 400;
    if (!response.ok) throw Error("日志加载失败");
    const result = await response.json();
    if (logState.request !== request) return;
    if (result.years.length) {
      logState.years = result.years;
      logOptions(0, ...result.years);
    }
    Object.assign(logState, {newer: result.newer, older: result.older, remote: true});
    logPosition(result.page ?? page, result.total, preserve);
    drawJournal(result.events, preserve);
  } catch {
    if (logState.request !== request) return;
    if (page === 1 && logState.page === 1 && logState.local.length && !logState.remote) {
      text("count", `本地 ${logState.local.length} 条`);
    } else if (page === 1 && logState.page === 1 && journalRows.length) {
      text("count", `已缓存 ${journalRows.length} 条`);
    } else {
      if (!logState.editing) byId("logPage").value = logState.pages ? String(logState.page) : "";
      text("count", "日志加载失败");
    }
    if (transient) {
      // A single timer, then one opportunity on the next archive packet.
      // Further recovery requires a real network transition or a new action.
      const pending = {onData: attempt === "delay",
                       run: reason => loadJournal(page, cursor, preserve || page === logState.page, reason)};
      logState.retry = pending;
      if (attempt === "initial") pending.timer = setTimeout(() => {
        if (logState.retry === pending && !logBusy()) return pending.run("delay");
      }, 1400);
    }
    return;
  } finally {
    clearTimeout(timeout);
    if (logState.request === request) {
      logState.request = null;
      logControls();
    }
  }
  if (logState.page === 1 && logState.refresh) return firstLogPage(true);
}

function visibleCalendarNotes(events) {
  // Filter the complete local volume before search or pagination. Do not
  // modify the original log, or hide weather observations with the same name.
  const terms = new Set();
  for (const [minute, body] of events) {
    if (body.startsWith("节气 · ")) terms.add(`${minute}|${body.slice(5)}`);
  }
  return events.filter(([minute,body]) =>
    !/^节日 · (大雪|清明|冬至)$/.test(body) || !terms.has(`${minute}|${body.slice(5)}`));
}

function firstLogPage(preserve) {
  clearTimeout(logState.debounce);
  logState.debounce = null;
  logState.refresh = false;
  const records = visibleCalendarNotes(data.events).reverse().sort((a, b) => b[0] - a[0]);
  const filters = logFields.map(([, id]) => Number(byId(id).value));
  const category = selectedCategory(), place = selectedLogPlace();
  const link = byId("logsWindow");
  if (link) link.href = place === "all" ? "/logs" : `/logs?place=${place}`;
  const term = foldLog(logQuery());
  logState.local = records.filter(([m, body]) => {
    if (term && !foldLog(body).includes(term)) return false;
    if (category || place !== "all") {
      const label = logCategoryOf(body);
      if (category && label !== category) return false;
      if (place !== "all" && logPlaceOf(body, label) !== place) return false;
    }
    const date = islandDateParts(logTick(m));
    return filters.every((value, i) => !value || date[i] === value);
  });
  if (!logState.remote || !preserve) {
    if (!logState.years && records.length) {
      logOptions(0, islandDateParts(logTick(records.at(-1)[0]))[0], islandDateParts(logTick(records[0][0]))[0]);
    }
    localPage(1, preserve);
  }
  if (live && typeof fetch === "function") return loadJournal(1, {}, preserve);
}

function queueLogSearch(composing) {
  // Invalidate the previous response as soon as typing begins, even before
  // the next request is issued or the input method has committed its text.
  clearLogRetry();
  logState.request?.abort();
  logState.request = null;
  logState.composing = composing;
  clearTimeout(logState.debounce);
  logState.debounce = composing ? null : setTimeout(() => firstLogPage(false), 180);
  logControls();
}

function journal() {
  dayPicker();
  if (!logState.initialized) {
    if (live) globalThis.addEventListener?.("online", () => {
      if (!logBusy()) return logState.retry?.run("online");
    });
    logOptions(0, 1, 0);
    logOptions(1, 1, 12);
    logOptions(2, 1, 30);
    const search = byId("logQuery");
    search.oncompositionstart = () => queueLogSearch(true);
    search.oncompositionend = () => queueLogSearch(false);
    search.oninput = event => queueLogSearch(logState.composing || event.isComposing);
    search.onkeydown = event => {
      if (logState.composing || event.isComposing) return;
      if (event.key !== "Enter" && event.key !== "Escape") return;
      event.preventDefault();
      if (event.key === "Escape") search.value = "";
      return firstLogPage(false);
    };
    for (const [, id] of logFields) byId(id).onchange = () => firstLogPage(false);
    const place = byId("logPlace");
    place.value = (globalThis.location?.search && new URLSearchParams(location.search).get("place")) || "all";
    if (!place.value) place.value = "all";
    place.onchange = () => {
      if (typeof history !== "undefined" && /^https?:$/.test(location.protocol)) {
        const url = new URL(location.href);
        if (place.value === "all") url.searchParams.delete("place");
        else url.searchParams.set("place", place.value);
        history.replaceState(history.state, "", url);
      }
      return firstLogPage(false);
    };
    byId("logCategory").onchange = () => firstLogPage(false);
    byId("logClear").onclick = () => {
      place.value = "all";
      byId("logCategory").value = "";
      search.value = "";
      logState.composing = false;
      for (const [, id] of logFields) byId(id).value = "";
      return place.onchange();
    };
    byId("logNext").onclick = () => logState.remote
      ? loadJournal(logState.page + 1, {before: logState.older}, false) : localPage(logState.page + 1, false);
    byId("logPrev").onclick = () => logState.remote
      ? loadJournal(logState.page - 1, {after: logState.newer}, false) : localPage(logState.page - 1, false);
    byId("logFirst").onclick = () => firstLogPage(false);
    const page = byId("logPage");
    page.onfocus = () => page.select();
    page.oninput = () => {
      if (logState.remote) clearLogRetry();
      logState.editing = true;
    };
    page.onkeydown = event => {
      if (event.isComposing || !["Enter", "Escape"].includes(event.key)) return;
      event.preventDefault();
      if (event.key === "Enter") return jumpLogPage();
      page.value = String(logState.page);
      logState.editing = false;
    };
    byId("logGo").onclick = jumpLogPage;
    logState.initialized = true;
  }
  if (logState.page === 1 && !logBusy()) return firstLogPage(true);
  logState.refresh = true;
}
