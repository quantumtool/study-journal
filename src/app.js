(function () {
  "use strict"

  const M = globalThis.Ledger
  const storageKey = globalThis.ledgerStorageKey
  const demo = storageKey === "study-journal-demo-v1"
  const endpoint = globalThis.ledgerCodexEndpoint
  const main = document.getElementById("main-content")
  const dialog = document.getElementById("dialog")
  const inputFile = document.getElementById("import-file")
  const notice = document.getElementById("notice")
  const copy = value => JSON.parse(JSON.stringify(value))
  const html = value => String(value ?? "").replace(/[&<>"']/g, char =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]
  )
  let stored = null
  let storageAvailable = true
  let data = copy(globalThis.ledgerInitialData)
  let noticeTimer
  let speaking = false
  let analysisQueue = Promise.resolve()
  const queuedAnalyses = new Set()

  try {
    stored = localStorage.getItem(storageKey)
    if (stored) data = M.checkData(JSON.parse(stored))
  } catch (error) {
    storageAvailable = false
    notify("旧备份无法载入，或浏览器未开放本地保存。当前内容可用备份入口另存。")
  }

  const views = ["records", "graph", "review"]
  const latest = () => data.records.reduce((last, record) => record.date > last ? record.date : last, data.period.start)
  let focusedDay = latest()
  let week = M.weekFor(data.period, focusedDay)
  let showingWeek = true
  let view = views.includes(location.hash.slice(1)) ? location.hash.slice(1) : "records"
  const filters = { q: "", category: "", ai: "" }
  const isExample = () => demo && Object.hasOwn(data.sources, "S-01") && data.sources["S-01"].type === "演示"
  const md = date => date.slice(5).replace("-", "/")
  const weekName = number => number >= 1 ? `第 ${number} 周` : `学期前 ${1 - number} 周`
  const shortDate = date => `${md(date)} 周${M.calendarDay(date)}`
  const dayRecords = date => data.records.filter(record => record.date === date)
  const recordById = id => data.records.find(record => record.id === id)

  function notify(message) {
    notice.textContent = message
    notice.hidden = false
    clearTimeout(noticeTimer)
    noticeTimer = setTimeout(() => { notice.hidden = true }, 5500)
  }

  function persist(next) {
    M.checkData(next)
    if (storageAvailable && localStorage.getItem(storageKey) !== stored) {
      throw new Error("另一个标签页刚刚修改了记事簿。请刷新后重试，或先复制当前输入。")
    }
    if (storageAvailable) {
      const serialized = JSON.stringify(next)
      try {
        localStorage.setItem(storageKey, serialized)
        stored = serialized
      } catch (error) {
        storageAvailable = false
      }
    }
    data = next
  }

  function changeData(change) {
    const next = copy(data)
    change(next)
    persist(next)
  }

  function showView(next) {
    if (!views.includes(next)) return
    view = next
    if (location.hash !== "#" + view) history.replaceState(null, "", "#" + view)
    window.scrollTo({ top: 0, behavior: "instant" })
    render()
  }

  function showDialog(markup, label) {
    dialog.innerHTML = `<div class="dialog-inner">${markup}</div>`
    dialog.setAttribute("aria-label", label)
    if (!dialog.open) dialog.showModal()
  }

  function heading(title, eyebrow = "") {
    return `<div class="dialog-heading"><div>${eyebrow ? `<small>${html(eyebrow)}</small>` : ""}
      <h2>${html(title)}</h2></div><button class="close" type="button" data-action="close" aria-label="关闭">×</button></div>`
  }

  function options(list, value, empty) {
    return (empty ? `<option value="">${html(empty)}</option>` : "") +
      list.map(item => `<option value="${html(item)}"${item === value ? " selected" : ""}>${html(item)}</option>`).join("")
  }

  function pill(value, style = "") {
    return `<span class="pill ${style}">${html(value)}</span>`
  }

  function labels(records) {
    const present = new Set(records.flatMap(record => record.refs).map(ref => data.sources[ref]?.type).filter(Boolean))
    return [...present].map(label => pill(label)).join("")
  }

  function hero(title, subtitle, actions = "") {
    const scope = isExample() ? "示例记事簿" : "个人学习与生活记录"
    return `<header class="hero"><div><p class="scope">${scope}</p><h1>${title}</h1><p>${subtitle}</p></div>
      <div class="hero-aside">${actions}</div></header>`
  }

  function weekRecords(number) {
    return data.records.filter(record => M.weekFor(data.period, record.date) === number)
  }

  function dateSummary(date) {
    const notes = data.days[date]
    const records = dayRecords(date)
    const first = records.find(record => record.tags.length)
    const next = notes?.next || (first ? M.suggest(first, M.related(data.records, first)) : "")
    return {
      text: notes?.text || (records.length ? "当天还没有填写个人感受。" : "目前没有这一天的事件资料。"),
      kind: notes?.kind || "日记",
      refs: notes?.refs || [],
      next
    }
  }

  function dateCard() {
    const daily = dateSummary(focusedDay)
    const summaries = dayRecords(focusedDay)
    const refs = labels(summaries)
    return `<section class="panel sidepanel">
      <p class="index">${html(shortDate(focusedDay))}</p><h2>当天回顾</h2>
      <p class="muted">${html(daily.kind)}</p><p>${html(daily.text)}</p>
      ${daily.next ? `<h3>下一步</h3><p>${html(daily.next)}</p>` : ""}
      <button type="button" class="button" data-view="review">打开每日复盘</button>
      ${refs ? `<div class="source-bar"><small>当天数据来源</small>${refs}</div>` : ""}
    </section>`
  }

  function aiCard(records) {
    const counts = M.count(records)
    const leads = records.filter(record => record.ai.level === "线索").length
    return `<section class="panel sidepanel"><h2>AI 参与依据</h2>
      <ul class="small-list">
        <li><span>有直接记录</span><strong>${counts.ai}</strong></li>
        <li><span>仅有会话线索</span><strong>${leads}</strong></li>
        <li><span>按使用习惯推断</span><strong>${counts.inferred}</strong></li>
      </ul></section>`
  }

  function recordsPage() {
    const availableWeeks = M.weeks(data)
    const selected = availableWeeks.find(item => item.number === week) || availableWeeks.at(-1)
    week = selected.number
    const records = weekRecords(week)
    const stats = M.count(records)
    const dateButtons = Array.from({ length: 7 }, (_, index) => {
      const date = M.addDays(selected.start, index)
      const recordsToday = dayRecords(date)
      return `<button type="button" class="day-pill" data-date="${date}" aria-label="${date} 周${M.calendarDay(date)}" aria-pressed="${!showingWeek && date === focusedDay}">
        <span>周${M.calendarDay(date)}</span><strong>${date.slice(8)}</strong><em>${recordsToday.length} 件</em></button>`
    }).join("")
    const sidebar = availableWeeks.map(item =>
      `<button type="button" data-week="${item.number}" aria-pressed="${item.number === week}"><span>${html(weekName(item.number))}
      <small>${md(item.start)}–${md(item.end)}</small></span><span class="week-number">${weekRecords(item.number).length}</span></button>`
    ).join("")
    main.innerHTML = `<div class="page">
      ${hero("每日记录", `${html(weekName(week))}　${selected.start} 至 ${selected.end}`, '<span class="local">浏览器本地保存</span>')}
      <div class="layout">
        <aside class="week-sidebar" aria-label="周次"><h2>周次</h2>${sidebar}</aside>
        <section aria-label="记录列表">
          <div class="metrics">
            <div class="metric"><span>本周记录</span><strong>${stats.total}</strong></div>
            <div class="metric"><span>已有结果</span><strong>${stats.done}</strong></div>
            <div class="metric"><span>AI 参与有据</span><strong>${stats.ai}</strong></div>
          </div>
          <div class="panel dates" aria-label="按天筛选">${dateButtons}</div>
          <div class="panel">
            <div class="filterbar">
              <input type="search" class="field" id="search" aria-label="搜索记录" placeholder="搜索事项、标签或来源" value="${html(filters.q)}">
              <select class="field" id="category" aria-label="事项类型">${options(M.categories, filters.category, "所有类型")}</select>
              <select class="field" id="ai-filter" aria-label="AI 参与依据">${options(M.aiLevels, filters.ai, "所有 AI 依据")}</select>
              <button class="button" type="button" data-action="all-week" aria-pressed="${showingWeek}">整周</button>
            </div>
            <div id="table-region"></div>
          </div>
        </section>
        <aside aria-label="日期与AI摘要">${dateCard()}${aiCard(records)}</aside>
      </div>
    </div>`
    renderTable()
  }

  function renderTable() {
    const periodRecords = showingWeek ? weekRecords(week) : dayRecords(focusedDay)
    const query = filters.q.trim().toLocaleLowerCase()
    const records = periodRecords.filter(record =>
      (!filters.category || record.category === filters.category) &&
      (!filters.ai || record.ai.level === filters.ai) &&
      (!query || [record.title, record.detail, record.ai.work, record.ai.tool, ...record.tags, ...record.refs]
        .join(" ").toLocaleLowerCase().includes(query))
    )
    const ordered = records.slice().sort((a, b) =>
      b.date.localeCompare(a.date) || data.records.indexOf(a) - data.records.indexOf(b)
    )
    const label = showingWeek ? "整周" : shortDate(focusedDay)
    const caption = `<p class="table-caption" aria-live="polite">${html(label)}显示 ${ordered.length} 条</p>`
    const root = document.getElementById("table-region")
    if (!ordered.length) {
      root.innerHTML = caption + `<p class="empty">${periodRecords.length ? "没有符合筛选条件的记录。" : "这段时间还没有可显示的事件。"} </p>`
      return
    }
    const rows = ordered.map(record => {
      const aiStyle = record.ai.level === "确认" ? "success" : record.ai.level === "推断" ? "pending" : ""
      const doneStyle = M.done.has(record.status) ? "success" : "pending"
      const sourceType = [...new Set(record.refs.map(ref => data.sources[ref]?.type).filter(Boolean))]
      return `<tr>
        <td class="time-cell">${md(record.date)}<br>${html(record.time || "时段未记")}</td>
        <td><button type="button" class="record-title" data-record="${html(record.id)}">${html(record.title)}</button>
        <small class="record-category">${html(record.category)}${sourceType.length ? "　" + html(sourceType.join("、")) : ""}</small></td>
        <td>${pill(record.status, doneStyle)}</td>
        <td class="record-ai">${pill(record.ai.level, aiStyle)}${record.ai.tool ? `<span>${html(record.ai.tool)}</span>` : ""}</td>
      </tr>`
    }).join("")
    root.innerHTML = caption + `<div class="table-wrap"><table class="records-table"><thead><tr>
      <th scope="col">日期、时间</th><th scope="col">做过的事</th><th scope="col">进度</th><th scope="col">AI 参与</th>
      </tr></thead><tbody>${rows}</tbody></table></div>`
  }

  function linkedRecords(matches) {
    if (!matches.length) return '<p class="muted">还没有带共同标签的过往记录。</p>'
    return `<div class="links">${matches.map(({ record, matches, gap }) => `
      <button type="button" class="related" data-record="${html(record.id)}">
      <span>${html(record.title)}<br><small>共同标签 ${html(matches.join("、"))}</small></span>
      <small>${gap ? gap + " 天前" : "同日"}</small></button>`).join("")}</div>`
  }

  function graphPage() {
    const cases = data.cases.map(item => `<article class="case-card">
      <h2>${html(item.title)}</h2><p>${html(item.claim)}</p>
      <div class="network">${item.steps.map(step => {
        const record = recordById(step.id)
        return `<button type="button" class="network-step" data-record="${html(step.id)}">
          <small>${html(shortDate(record.date))}　${html(record.id)}</small><strong>${html(step.label)}</strong>
          <span>${html(step.relation)}</span></button>`
      }).join("")}</div>
      <div class="network-footer"><p><b>还需核对</b>${html(item.caution)}</p><p><b>下一步</b>${html(item.next)}</p></div>
      </article>`).join("")
    const recent = data.records
      .filter(record => record.date === focusedDay && record.tags.length)
      .map(record => ({ record, matches: M.related(data.records, record) }))
      .filter(item => item.matches.length)
      .slice(0, 3)
    const dynamic = recent.map(({ record, matches }) => `<article class="case-card">
      <h3>${html(record.title)}</h3><p>${html(M.suggest(record, matches))}</p>
      <div class="source-bar">${linkedRecords(matches)}</div></article>`).join("")
    main.innerHTML = `<div class="page">
      ${hero("思维网络", "点击节点查看依据。箭头表示过程衔接或主题关联。")}
      <div class="case-stack">${cases || '<div class="panel empty">还没有整理好的关系图。已有记录的共同标签见下方。</div>'}
      ${dynamic ? `<h2 class="section-title">${html(shortDate(focusedDay))}的共同标签</h2>${dynamic}` : ""}
      </div></div>`
  }

  function reviewText(date, records, daily) {
    const counts = M.count(records)
    const top = records.slice(0, 4).map(record => record.title).join("、")
    return `${date}复盘。今天有${counts.total}项记录，${counts.done}项已有结果，${counts.ai}项有AI参与记录。 ` +
      (top ? `其中包括${top}。 ` : "") + daily.text +
      (daily.next ? ` 下一步可以${daily.next}` : "") +
      " 把能核对的一步记下来，就有了下次继续的起点。"
  }

  function reviewPage() {
    const records = dayRecords(focusedDay)
    const daily = dateSummary(focusedDay)
    const counts = M.count(records)
    const aiRows = records.filter(record => ["确认", "推断", "线索"].includes(record.ai.level))
    const audioButton = ("speechSynthesis" in window)
      ? '<button class="button" type="button" data-action="read-review">朗读复盘</button>' : ""
    const noteSources = daily.refs.map(ref => `<span class="pill">${html(ref)}</span>`).join("")
    const list = records.map(record => `<li><button type="button" class="text-button" data-record="${html(record.id)}">
      ${html(record.title)}</button> <small class="muted">${html(record.status)}</small></li>`).join("")
    main.innerHTML = `<div class="page">
      ${hero("每日复盘", "回看自己做了什么、AI参与到哪里，以及下一次还能验证什么。",
          `<label class="review-date">日期 <input type="date" class="field" id="review-date" value="${focusedDay}"></label>`)}
      <div class="review-layout">
        <section class="panel review-card"><h2>${html(focusedDay)}　周${M.calendarDay(focusedDay)}</h2>
          <p class="muted">${counts.total} 项记录，${counts.done} 项已有结果</p>
          <ol class="review-list">${list}</ol>${list ? "" : '<p class="empty">这一天还没有登记事件。</p>'}
        </section>
        <section class="panel review-card"><h2>${html(daily.kind)}</h2><p>${html(daily.text)}</p>
          ${daily.next ? `<h3>下一步</h3><p>${html(daily.next)}</p>` : ""}
          ${aiRows.length ? `<h3>AI 参与</h3><ul class="review-list">${aiRows.map(record =>
            `<li>${html(record.title)}<br><small class="muted">${html(record.ai.level)}　${html(record.ai.work || "记录有参与线索")}</small></li>`
          ).join("")}</ul>` : ""}
          ${noteSources ? `<div class="source-bar"><small>复盘出处</small>${noteSources}</div>` : ""}
          <div class="review-tools">${audioButton}<button type="button" class="button" data-action="edit-note">编辑感受</button></div>
        </section>
      </div></div>`
  }

  function render() {
    document.querySelectorAll(".nav-tab").forEach(button => {
      if (button.dataset.view === view) button.setAttribute("aria-current", "page")
      else button.removeAttribute("aria-current")
    })
    if (view === "records") recordsPage()
    if (view === "graph") graphPage()
    if (view === "review") reviewPage()
  }

  function details(id) {
    const record = recordById(id)
    if (!record) return
    const matches = M.related(data.records, record)
    const sourceText = record.refs.map(ref => {
      const source = data.sources[ref]
      return `<p><span class="pill">${html(ref)}</span> ${html(source.label)}<br><small class="muted">${html(source.locator)}</small></p>`
    }).join("")
    showDialog(`
      ${heading(record.title, `${record.date}　${record.time || "时段未记"}　${record.category}`)}
      <p>${pill(record.status, M.done.has(record.status) ? "success" : "pending")} ${record.tags.map(tag => pill(tag)).join(" ")}</p>
      <div class="detail-line"><b>记事</b><p>${html(record.detail || "无补充说明")}</p></div>
      <div class="detail-line"><b>AI 参与　${html(record.ai.level)}</b>
      <p>${html([record.ai.tool, record.ai.work].filter(Boolean).join("　") || "暂无具体记录")}</p></div>
      ${sourceText ? `<div class="detail-line"><b>出处</b>${sourceText}</div>` : ""}
      <div class="detail-line"><b>可关联的旧记录</b>${linkedRecords(matches)}</div>
      <div class="detail-line"><b>按标签推演</b><p>${html(M.suggest(record, matches))}</p></div>
      ${record.analysis ? `<div class="detail-line"><b>已保存的 AI 复盘</b><pre>${html(record.analysis)}</pre></div>` : ""}
      <div class="form-actions">
        ${endpoint ? `<button class="button" data-analyze="${html(id)}" ${queuedAnalyses.has(id) ? "disabled" : ""}>
          ${queuedAnalyses.has(id) ? "等候 Codex 复盘" : "用 Codex 复盘"}</button>` : ""}
        <button type="button" class="button" data-copy="${html(id)}">复制 AI 复盘请求</button>
        <button type="button" class="button primary" data-edit="${html(id)}">编辑记录</button>
      </div>`, "事件详情")
  }

  function editRecord(id) {
    const existing = id ? recordById(id) : null
    const record = existing || {
      date: focusedDay, title: "", time: "", category: "课堂学习", status: "已完成",
      detail: "", tags: [], ai: {level: "未记载", tool: "", work: ""}
    }
    showDialog(`
      ${heading(existing ? "编辑记录" : "新增记录")}
      <form id="record-form" data-id="${html(id || "")}">
        <div class="form-grid">
          <label>日期<input class="field" type="date" name="date" required value="${html(record.date)}"></label>
          <label>时段<input class="field" name="time" maxlength="34" placeholder="例如 14:30 或 下午" value="${html(record.time)}"></label>
          <label class="wide">做过的事<input class="field" name="title" maxlength="130" required value="${html(record.title)}"></label>
          <label>类型<select class="field" name="category">${options(M.categories, record.category)}</select></label>
          <label>进度<select class="field" name="status">${options(M.statuses, record.status)}</select></label>
          <label class="wide">细节<textarea class="field" name="detail" maxlength="1800">${html(record.detail)}</textarea></label>
          <label>AI 参与依据<select class="field" name="level">${options(M.aiLevels, record.ai.level)}</select></label>
          <label>AI 工具<input class="field" name="tool" maxlength="70" value="${html(record.ai.tool)}"></label>
          <label class="wide">AI 做了什么<input class="field" name="work" maxlength="430" value="${html(record.ai.work)}"></label>
          <label>标签<input class="field" name="tags" maxlength="200" placeholder="例如 课件整理、复习" value="${html(record.tags.join("、"))}"></label>
          <label>附加出处<input class="field" name="source" maxlength="300" placeholder="文件、页码或自己的口述"></label>
          ${existing ? `<label class="wide">AI 复盘结果<textarea class="field" name="analysis" maxlength="6000" placeholder="可粘贴 GPT / Codex 的复盘结果">${html(record.analysis)}</textarea></label>` : ""}
        </div>
        <div class="form-actions">
          ${existing ? `<button type="button" class="button danger" data-remove="${html(id)}">删除</button>` : ""}
          <button type="button" class="button" data-action="close">取消</button>
          <button type="submit" class="button primary">保存并关联</button>
        </div>
      </form>`, existing ? "编辑记录" : "新增记录")
  }

  function editNote() {
    const note = data.days[focusedDay]
    showDialog(`${heading("编辑当天感受", focusedDay)}
      <form id="note-form" data-date="${focusedDay}"><div class="form-grid">
      <label class="wide">吐槽、感谢或思考<textarea class="field" name="text" maxlength="1200" required>${note?.kind === "口述感受" || note?.kind === "本人复盘" ? html(note.text) : ""}</textarea></label>
      <label class="wide">下一步<input class="field" name="next" maxlength="300" value="${html(note?.next)}"></label>
      </div><div class="form-actions"><button class="button primary" type="submit">保存感受</button></div></form>`, "编辑当天感受")
  }

  function saveRecord(form) {
    const values = new FormData(form)
    const value = name => String(values.get(name) ?? "").trim()
    const previous = form.dataset.id ? recordById(form.dataset.id) : null
    const id = previous?.id || `R${globalThis.crypto?.randomUUID?.() || Date.now() + "-" + Math.random().toString(36).slice(2)}`
    const tags = [...new Set(value("tags").split(/[,，、\s]+/).filter(Boolean))].slice(0, 12)
    const record = {
      ...previous, id, date: value("date"), time: value("time"), title: value("title"),
      category: value("category"), status: value("status"), detail: value("detail"), tags,
      refs: [...(previous?.refs || [])],
      ai: { level: value("level"), tool: value("tool"), work: value("work") }
    }
    if (previous) record.analysis = value("analysis")
    if (!M.validDate(record.date) || !record.title) throw new Error("请填写真实可用的日期和事项。")
    changeData(next => {
      if (value("source")) {
        const ref = `本地-${Date.now().toString(36)}`
        next.sources[ref] = { type: "本人补录", label: "手动添加的出处", locator: value("source") }
        record.refs.push(ref)
      }
      if (previous) {
        const index = next.records.findIndex(item => item.id === id)
        next.records[index] = record
      } else {
        next.records.push(record)
      }
    })
    focusedDay = record.date
    week = M.weekFor(data.period, focusedDay)
    showingWeek = false
    render()
    details(id)
    notify(storageAvailable ? "记录已保存，已计算共同标签。" : "已更新当前页面，请导出备份保存。")
    if (endpoint && !previous) enqueueAnalysis(id)
  }

  function enqueueAnalysis(id) {
    if (!endpoint || queuedAnalyses.has(id)) return
    queuedAnalyses.add(id)
    details(id)
    analysisQueue = analysisQueue.then(() => runAnalysis(id)).finally(() => {
      queuedAnalyses.delete(id)
      if (dialog.open && dialog.querySelector("[data-edit]")?.dataset.edit === id) details(id)
    })
  }

  async function runAnalysis(id) {
    const record = recordById(id)
    if (!record) return
    const snapshot = JSON.stringify(record)
    notify("Codex 正在根据这条记录和候选关联生成复盘。")
    try {
      const response = await fetch(endpoint, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt: M.promptFor(data.records, record) })
      })
      const result = await response.json()
      if (!response.ok || typeof result.analysis !== "string") throw new Error(result.error || "Codex 复盘暂不可用。")
      if (!recordById(id)) return
      if (JSON.stringify(recordById(id)) !== snapshot) {
        notify("生成期间记录已变更，可重新发起复盘。")
        return
      }
      changeData(next => {
        next.records.find(item => item.id === id).analysis = result.analysis
      })
      notify("AI 复盘已写入这条记录。")
    } catch (error) {
      notify(error.message || "Codex 复盘没有生成，可以复制复盘请求。")
    }
  }

  function backup() {
    showDialog(`${heading("备份与恢复")}
      <p>JSON 备份包含私人记录、感受、出处和关系图。CSV 可以在表格软件中打开。</p>
      <div class="form-actions">
        ${isExample() ? '<button type="button" class="button" data-action="reset-demo">清空示例</button>' : ""}
        <button type="button" class="button" data-action="import">导入 JSON</button>
        <button type="button" class="button" data-action="csv">导出 CSV</button>
        <button type="button" class="button primary" data-action="json">导出 JSON</button>
      </div>`, "备份与恢复")
  }

  function download(contents, filename, type) {
    const url = URL.createObjectURL(new Blob([contents], { type }))
    const link = document.createElement("a")
    link.href = url
    link.download = filename
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text)
      notify("复盘请求已复制。可以发给 GPT 或 Codex。")
    } catch (error) {
      showDialog(`${heading("复制 AI 复盘请求")}
        <textarea class="field" aria-label="复盘请求" style="width:100%;min-height:260px" readonly>${html(text)}</textarea>`, "复制 AI 复盘请求")
      dialog.querySelector("textarea").select()
    }
  }

  function speak() {
    if (!("speechSynthesis" in window)) return
    if (speaking) {
      speechSynthesis.cancel()
      speaking = false
      const button = document.querySelector('[data-action="read-review"]')
      if (button) button.textContent = "朗读复盘"
      return
    }
    const voice = speechSynthesis.getVoices().find(item => item.localService && item.lang.toLowerCase().startsWith("zh"))
    if (!voice) {
      notify("浏览器当前没有可用的本机中文语音。")
      return
    }
    const utterance = new SpeechSynthesisUtterance(reviewText(focusedDay, dayRecords(focusedDay), dateSummary(focusedDay)))
    utterance.lang = "zh-CN"
    utterance.voice = voice
    const button = document.querySelector('[data-action="read-review"]')
    speaking = true
    if (button) button.textContent = "停止朗读"
    utterance.onend = utterance.onerror = () => {
      speaking = false
      if (button) button.textContent = "朗读复盘"
    }
    speechSynthesis.speak(utterance)
  }

  function resetDemo() {
    const start = M.localToday()
    persist({ schema: 1, period: { start, end: M.addDays(start, 6), firstWeek: 1 }, records: [], days: {}, sources: {}, cases: [] })
    focusedDay = start
    week = 1
    dialog.close()
    showView("records")
    notify("现在可以开始填写自己的记录。")
  }

  document.addEventListener("click", event => {
    const button = event.target.closest("button, a[data-view]")
    if (!button) return
    const d = button.dataset
    try {
      if (d.view) { event.preventDefault(); showView(d.view); return }
      if (d.record) { details(d.record); return }
      if (d.edit) { editRecord(d.edit); return }
      if (d.analyze) { enqueueAnalysis(d.analyze); return }
      if (d.copy) { copyText(M.promptFor(data.records, recordById(d.copy))); return }
      if (d.remove && window.confirm("删除这条记录，并移除它在图中的节点？")) {
        changeData(next => {
          next.records = next.records.filter(item => item.id !== d.remove)
          next.cases = next.cases.map(item => ({ ...item, steps: item.steps.filter(step => step.id !== d.remove) }))
            .filter(item => item.steps.length >= 2)
        })
        dialog.close()
        render()
        notify("记录已移除。")
        return
      }
      if (d.week !== undefined) {
        week = Number(d.week)
        const weekData = M.weeks(data).find(item => item.number === week)
        focusedDay = weekRecords(week).reduce((last, record) => record.date > last ? record.date : last, weekData.start)
        showingWeek = true
        render()
        return
      }
      if (d.date) {
        focusedDay = d.date
        showingWeek = false
        render()
        return
      }
      if (button.id === "new-record") editRecord()
      if (button.id === "backup-button") backup()
      if (d.action === "close") dialog.close()
      if (d.action === "all-week") { showingWeek = true; render() }
      if (d.action === "edit-note") editNote()
      if (d.action === "read-review") speak()
      if (d.action === "import") inputFile.click()
      if (d.action === "json") download(JSON.stringify(data, null, 2), "学习记事簿.json", "application/json")
      if (d.action === "csv") download(M.csv(data.records), "事件明细.csv", "text/csv;charset=utf-8")
      if (d.action === "reset-demo" && window.confirm("清空当前示例，开始空白记事簿？")) resetDemo()
    } catch (error) {
      notify(error.message)
    }
  })

  main.addEventListener("input", event => {
    if (event.target.id === "search") { filters.q = event.target.value; renderTable() }
  })
  main.addEventListener("change", event => {
    if (event.target.id === "category") { filters.category = event.target.value; renderTable() }
    if (event.target.id === "ai-filter") { filters.ai = event.target.value; renderTable() }
    if (event.target.id === "review-date" && M.validDate(event.target.value)) {
      focusedDay = event.target.value
      week = M.weekFor(data.period, focusedDay)
      showingWeek = false
      render()
    }
  })
  dialog.addEventListener("submit", event => {
    event.preventDefault()
    const form = event.target
    try {
      if (form.id === "record-form") saveRecord(form)
      if (form.id === "note-form") {
        const values = new FormData(form)
        const text = String(values.get("text")).trim()
        if (!text) throw new Error("请写下至少一句感受。")
        changeData(next => {
          next.days[form.dataset.date] = { date: form.dataset.date, kind: "本人复盘",
            text, next: String(values.get("next")).trim(), refs: [] }
        })
        dialog.close()
        render()
        notify("当天感受已更新。")
      }
    } catch (error) {
      notify(error.message)
    }
  })
  inputFile.addEventListener("change", async () => {
    const file = inputFile.files[0]
    inputFile.value = ""
    if (!file) return
    try {
      if (file.size > 32 * 1024 * 1024) throw new Error("备份文件超过 32 MB。")
      const imported = M.checkData(JSON.parse(await file.text()))
      if (data.records.length && !window.confirm(`用备份中的 ${imported.records.length} 条记录替换当前记事簿？`)) return
      persist(imported)
      focusedDay = latest()
      week = M.weekFor(data.period, focusedDay)
      showingWeek = true
      dialog.close()
      showView("records")
      notify("备份已导入。")
    } catch (error) {
      notify(error.message || "导入失败。")
    }
  })

  window.addEventListener("hashchange", () => {
    const hash = location.hash.slice(1)
    if (views.includes(hash)) showView(hash)
  })
  render()
})()
