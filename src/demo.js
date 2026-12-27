"use strict"

// The public starter uses fictional entries. The private ledger is imported locally.
globalThis.ledgerStorageKey = "study-journal-demo-v1"
globalThis.ledgerInitialData = {
  schema: 1,
  period: { start: "2030-01-07", end: "2030-01-13", firstWeek: 1 },
  sources: {
    "S-01": { type: "演示", label: "课堂笔记", locator: "示例课次记录" },
    "S-02": { type: "演示", label: "成果说明", locator: "示例交付清单" },
    "S-03": { type: "演示", label: "个人回顾", locator: "示例日记" }
  },
  days: {
    "2030-01-07": { kind: "示例思考", text: "课堂照片积累得很快，回看时希望能直接找到需要的那一页。", next: "挑一组原图试着加上课次和主题。", refs: ["S-01"] },
    "2030-01-09": { kind: "示例思考", text: "OCR 把两处术语识别错了，改完后还需要回到上下文核对。", next: "对照原图抽检整理稿中的术语和例句。", refs: ["S-02"] },
    "2030-01-11": { kind: "示例思考", text: "试讲时留出最后半分钟回应问题，汇报的收尾从容了些。", next: "给两页结论补上可核对的出处。", refs: ["S-03"] }
  },
  records: [
    { id: "DEMO-1", date: "2030-01-07", time: "上午", category: "课堂学习", status: "已完成", title: "听人文课并拍下板书", detail: "给照片按课堂次序编号，保留了老师讨论的问题。", refs: ["S-01"], tags: ["课件整理", "课堂汇报"], ai: { level: "无", tool: "", work: "" } },
    { id: "DEMO-2", date: "2030-01-08", time: "晚上", category: "日常生活", status: "已完成", title: "和朋友饭后散步", detail: "记下走路后的感受，给下次留个参照。", refs: ["S-03"], tags: ["休息"], ai: { level: "无", tool: "", work: "" } },
    { id: "DEMO-3", date: "2030-01-09", time: "下午", category: "作业研究", status: "已产出", title: "把课件照片整理成可查找的笔记", detail: "统一标题，逐张对照原图抽查生僻词，保留缺页标记。", refs: ["S-02", "S-01"], tags: ["课件整理", "课堂汇报"], ai: { level: "确认", tool: "Codex", work: "按照片顺序识别文字，生成分课次的文档。" } },
    { id: "DEMO-4", date: "2030-01-10", time: "晚上", category: "作业研究", status: "推进中", title: "写小组汇报提纲", detail: "把三张课件里的相关例子并到同一个小节。", refs: ["S-01"], tags: ["课堂汇报", "小组协作"], ai: { level: "推断", tool: "", work: "回忆可能用过起草辅助，找不到那轮的记录。" } },
    { id: "DEMO-5", date: "2030-01-11", time: "上午", category: "课堂学习", status: "已完成", title: "完成五分钟计时试讲", detail: "试讲后调整一处节奏，报告已保存，等教授反馈。", refs: ["S-03", "S-02"], tags: ["课堂汇报", "课件整理"], ai: { level: "确认", tool: "GPT", work: "提供可压缩的段落与计时分配建议。" } },
    { id: "DEMO-6", date: "2030-01-11", time: "中午", category: "日常生活", status: "已完成", title: "午饭后休息半小时", detail: "给密集安排留出一段空闲。", refs: ["S-03"], tags: ["休息", "作息"], ai: { level: "无", tool: "", work: "" } },
    { id: "DEMO-7", date: "2030-01-11", time: "晚上", category: "行政待办", status: "待跟进", title: "排定下一周的复习时间", detail: "先列三门要复习的科目，日期等课程确认后再安排。", refs: ["S-03"], tags: ["期末复习"], ai: { level: "未记载", tool: "", work: "" } }
  ],
  cases: [{
    title: "从课堂照片到试讲",
    claim: "给课件照片标好出处，整理时能抽检，汇报时也能重新引用。",
    caution: "这个图使用虚构示例，箭头代表工作衔接。",
    next: "再核对三张原图，对试讲稿中的引用补页码。",
    steps: [
      { id: "DEMO-1", label: "收集课件", relation: "按课次拍照后保留照片编号。" },
      { id: "DEMO-3", label: "识别和校对", relation: "图片转文字后逐条对照关键术语。" },
      { id: "DEMO-5", label: "用于试讲", relation: "把核对过的例子选入汇报稿。" }
    ]
  }]
}
