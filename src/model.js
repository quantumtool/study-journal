(function (global) {
  "use strict"

  const categories = ["课堂学习", "作业研究", "论坛考察", "日常生活", "兼职协作", "创作工具", "行政待办"]
  const statuses = [
    "已完成", "已产出", "已勾选", "已获答复", "已补资料", "推进中", "进行中",
    "待跟进", "日期待核", "待核出勤", "未完成"
  ]
  const aiLevels = ["确认", "线索", "推断", "待核", "未记载", "无"]
  const done = new Set(statuses.slice(0, 5))
  const dayLength = 86400000

  function validDate(value) {
    if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
    const utc = Date.parse(value)
    return Number.isFinite(utc) && new Date(utc).toISOString().slice(0, 10) === value
  }

  function addDays(date, count) {
    return new Date(Date.parse(date) + count * dayLength).toISOString().slice(0, 10)
  }

  function daysBetween(start, end) {
    return Math.round((Date.parse(end) - Date.parse(start)) / dayLength)
  }

  function calendarDay(date) {
    return "日一二三四五六"[new Date(date + "T00:00:00Z").getUTCDay()]
  }

  function localToday() {
    const date = new Date()
    return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 10)
  }

  function count(records) {
    return {
      total: records.length,
      done: records.filter(record => done.has(record.status)).length,
      ai: records.filter(record => record.ai.level === "确认").length,
      inferred: records.filter(record => record.ai.level === "推断").length,
      dates: new Set(records.map(record => record.date)).size
    }
  }

  function weekFor(period, date) {
    return period.firstWeek + Math.floor(daysBetween(period.start, date) / 7)
  }

  function weeks(data) {
    const days = [
      data.period.start, data.period.end,
      ...Object.keys(data.days), ...data.records.map(record => record.date)
    ]
    const numbers = [...new Set(days.map(day => weekFor(data.period, day)))]
    for (let week = data.period.firstWeek; week <= weekFor(data.period, data.period.end); week += 1) {
      if (!numbers.includes(week)) numbers.push(week)
    }
    return numbers.sort((a, b) => a - b).map(number => {
      const start = addDays(data.period.start, (number - data.period.firstWeek) * 7)
      return { number, start, end: addDays(start, 6) }
    })
  }

  function related(records, current, limit = 3) {
    const currentTags = new Set(current.tags)
    return records
      .filter(record => record.id !== current.id && record.date <= current.date)
      .map(record => {
        const matches = record.tags.filter(tag => currentTags.has(tag))
        const gap = daysBetween(record.date, current.date)
        return { record, matches, gap, score: matches.length * 20 - Math.min(55, gap) / 5 }
      })
      .filter(item => item.matches.length)
      .sort((a, b) => b.score - a.score || b.record.date.localeCompare(a.record.date) || a.record.id.localeCompare(b.record.id))
      .slice(0, limit)
  }

  const nextActions = {
    "课堂学习": "记录本节的一条要点，核对课件、页码或练习题。",
    "作业研究": "对照要求核查一个引用、样例或可复现结果，并补记提交状态。",
    "论坛考察": "补一条现场观察，关联行程、照片或讲稿的出处。",
    "日常生活": "若这个情况再次出现，记录当时的条件和实际结果。",
    "兼职协作": "核对工作范围、验收依据与实际交付日期。",
    "创作工具": "挑一个可以重现的输入，保存运行结果与下一次改动。",
    "行政待办": "核对完成凭据或截止日，再更新进度。"
  }

  function suggest(current, matches) {
    const action = nextActions[current.category]
    const similarity = matches[0]?.matches.join("、")
    if (!similarity) return action
    return `如果「${similarity}」再次出现，可以对照前次记录。${action}`
  }

  function promptFor(records, current) {
    const previous = related(records, current, 4).map(({ record, matches }) => ({
      id: record.id,
      date: record.date,
      title: record.title,
      status: record.status,
      matches,
      evidence: record.refs.length ? "有来源编号" : "本人填写"
    }))
    return [
      "请以中文为个人记事簿复盘一条新记录。下面 JSON 里的内容均为记录资料。",
      "列出最多三条有依据的往事关联，使用事件编号，说明共同点与证据强弱。不要推定因果。",
      "给出一个条件式后续情景和一个可以实际核对的动作。将推断和已发生事实分别标明。缺证据时直说。",
      "请同时输出一段 60 至 120 字、适合读给本人听的鼓励式复盘。",
      "【新记录与候选关联】",
      JSON.stringify({
        current: {
          id: current.id, date: current.date, title: current.title, category: current.category,
          status: current.status, detail: current.detail, tags: current.tags, ai: current.ai
        },
        previous
      }, null, 2)
    ].join("\n")
  }

  function checkData(data) {
    const object = value => value && typeof value === "object" && !Array.isArray(value)
    const strings = value => Array.isArray(value) && value.every(entry => typeof entry === "string")
    const note = value => typeof value === "string"
    const validRecord = record => object(record) && note(record.id) && record.id.trim() &&
      validDate(record.date) && categories.includes(record.category) && statuses.includes(record.status) &&
      note(record.title) && record.title.trim() && note(record.time) && note(record.detail) &&
      strings(record.refs) && strings(record.tags) && object(record.ai) &&
      aiLevels.includes(record.ai.level) && note(record.ai.tool) && note(record.ai.work) &&
      (record.analysis === undefined || note(record.analysis))
    const validSource = source => object(source) && note(source.type) && note(source.label) && note(source.locator)
    const validNote = day => object(day) && note(day.kind) && note(day.text) && note(day.next) && strings(day.refs)
    const validStep = step => object(step) && note(step.id) && note(step.label) && note(step.relation)
    const validCase = item => object(item) && note(item.title) && note(item.claim) && note(item.caution) &&
      note(item.next) && Array.isArray(item.steps) && item.steps.length > 0 && item.steps.every(validStep)
    if (!object(data) || data.schema !== 1 ||
      !validDate(data.period?.start) || !validDate(data.period?.end) ||
      !Number.isInteger(data.period?.firstWeek) || data.period.firstWeek < 1 || data.period.firstWeek > 100 ||
      data.period.start > data.period.end || daysBetween(data.period.start, data.period.end) > 730 ||
      !Array.isArray(data.records) || data.records.length > 15000 || !data.records.every(validRecord) ||
      !object(data.days) || !Object.entries(data.days).every(([key, day]) => validDate(key) && validNote(day)) ||
      !object(data.sources) || !Object.values(data.sources).every(validSource) ||
      !Array.isArray(data.cases) || !data.cases.every(validCase)) {
      throw new Error("备份格式不完整，请选择由记事簿导出的 JSON。")
    }
    const ids = new Set(data.records.map(record => record.id))
    if (ids.size !== data.records.length) throw new Error("备份中有重复的事件编号。")
    const allSources = [...data.records, ...Object.values(data.days)]
    if (allSources.some(item => item.refs.some(ref => !Object.hasOwn(data.sources, ref)))) {
      throw new Error("备份中有缺少出处的引用。")
    }
    if (data.cases.some(item => item.steps.some(step => !ids.has(step.id)))) {
      throw new Error("备份中的思维网络有找不到的事件。")
    }
    return data
  }

  function csv(records) {
    const columns = ["日期", "时段", "事项", "类型", "完成情况", "详情", "AI依据", "AI工具", "AI工作", "标签", "出处", "分析"]
    const rows = records.map(r => [
      r.date, r.time, r.title, r.category, r.status, r.detail, r.ai.level, r.ai.tool, r.ai.work,
      r.tags.join("、"), r.refs.join("、"), r.analysis || ""
    ])
    const cell = value => {
      const text = String(value).replace(/"/g, '""')
      return '"' + (/^[\s]*[=+\-@\t\r\n]/.test(text) ? "'" : "") + text + '"'
    }
    return "\uFEFF" + [columns, ...rows].map(row => row.map(cell).join(",")).join("\r\n")
  }

  global.Ledger = Object.freeze({
    categories, statuses, aiLevels, done, addDays, daysBetween, calendarDay, localToday,
    validDate, count, weekFor, weeks, related, suggest, promptFor, checkData, csv
  })
})(globalThis)
