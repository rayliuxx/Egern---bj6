// Egern Generic Widget: Beijing vehicle plate restriction
// 京牌小客车，尾号 6。仅手动查看，不发送通知。
// 节假日/调休由 timor.tech API 查询；官方限行轮换表按北京市政府公告维护。

const PLATE_TAIL = "6";
const HOLIDAY_API = "https://timor.tech/api/holiday/info/";

function ymd(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function addDays(d, n) {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  x.setDate(x.getDate() + n);
  return x;
}

function weekdayCN(d) {
  return ["周日", "周一", "周二", "周三", "周四", "周五", "周六"][d.getDay()];
}

// 每个周期数组按周一至周五排列。
const ROTATIONS = [
  { start: "2026-03-30", end: "2026-06-28", days: ["2和7", "3和8", "4和9", "5和0", "1和6"] },
  { start: "2026-06-29", end: "2026-09-27", days: ["1和6", "2和7", "3和8", "4和9", "5和0"] },
  { start: "2026-09-28", end: "2026-12-27", days: ["5和0", "1和6", "2和7", "3和8", "4和9"] },
  { start: "2026-12-28", end: "2027-03-28", days: ["4和9", "5和0", "1和6", "2和7", "3和8"] }
];

async function getHolidayInfo(dateStr) {
  const response = await ctx.http.get(HOLIDAY_API + dateStr, { timeout: 8000 });
  if (response.status !== 200) throw new Error(`节假日接口 HTTP ${response.status}`);
  const data = await response.json();
  if (!data || data.code !== 0 || !data.type) throw new Error("节假日接口返回异常");
  return data;
}

function evaluate(date, holidayInfo) {
  const dateStr = ymd(date);
  const day = date.getDay();
  const type = holidayInfo.type.type;
  const typeName = holidayInfo.type.name || "";

  // 北京公告明确：因法定节假日调休而调整为上班的周六、周日，仍不实施尾号限行。
  if (day === 0 || day === 6) {
    return { limited: false, reason: type === 3 ? "周末调休上班日，按北京规定不限行" : "周末不限行", dateStr, typeName };
  }

  // type 2 = 法定节假日；即使落在周一至周五，也不限行。
  if (type === 2) {
    return { limited: false, reason: `${typeName || "法定节假日"}，不限行`, dateStr, typeName };
  }

  // type 0 = 正常工作日；type 3 应是调休工作日，若发生在工作日则按工作日处理。
  if (type !== 0 && type !== 3) {
    return { limited: null, reason: `无法确认日期属性（${typeName || "未知"}）`, dateStr, typeName };
  }

  const rotation = ROTATIONS.find(r => dateStr >= r.start && dateStr <= r.end);
  if (!rotation) {
    return { limited: null, reason: "当前日期超出已录入的官方轮换周期，请更新模块", dateStr, typeName };
  }

  const restriction = rotation.days[day - 1];
  const tails = restriction.split("和");
  const limited = tails.includes(PLATE_TAIL);
  return {
    limited,
    reason: limited ? `尾号 ${PLATE_TAIL} 今日限行` : `尾号 ${PLATE_TAIL} 今日不限行`,
    restriction,
    dateStr,
    typeName,
    period: `${rotation.start} 至 ${rotation.end}`
  };
}

function textNode(text, size, color, weight) {
  return {
    type: "text",
    text,
    font: { size: size || "body", weight: weight || "regular" },
    textColor: color || "#FFFFFF",
    maxLines: 2,
    minScale: 0.7
  };
}

export default async function(ctx) {
  // 固定按北京时间取日期，避免手机处于境外时误用当地日期。
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Shanghai",
    year: "numeric", month: "2-digit", day: "2-digit"
  }).formatToParts(new Date());
  const part = (key) => parts.find(p => p.type === key).value;
  const today = new Date(Number(part("year")), Number(part("month")) - 1, Number(part("day")));
  const tomorrow = addDays(today, 1);

  let todayResult, tomorrowResult, apiError = null;
  try {
    const [todayInfo, tomorrowInfo] = await Promise.all([
      getHolidayInfo(ymd(today)),
      getHolidayInfo(ymd(tomorrow))
    ]);
    todayResult = evaluate(today, todayInfo);
    tomorrowResult = evaluate(tomorrow, tomorrowInfo);
  } catch (e) {
    apiError = String(e && e.message ? e.message : e);
  }

  const children = [
    textNode("北京机动车尾号限行", "headline", "#FFFFFF", "bold"),
    textNode(`京牌小客车 · 尾号 ${PLATE_TAIL}`, "caption", "#B8C7D9"),
    { type: "spacer", length: 5 }
  ];

  if (apiError) {
    children.push(textNode("暂时无法取得节假日/调休数据", "body", "#FFCC66", "semibold"));
    children.push(textNode(apiError, "caption", "#D7DCE2"));
    children.push(textNode("请检查网络后重新刷新；数据不可用时不作限行结论。", "caption", "#D7DCE2"));
  } else {
    const addResult = (label, date, result) => {
      children.push(textNode(`${label} · ${ymd(date)} ${weekdayCN(date)}`, "caption", "#B8C7D9", "semibold"));
      let status;
      let color;
      if (result.limited === true) {
        status = "限行";
        color = "#FF6B6B";
      } else if (result.limited === false) {
        status = "不限行";
        color = "#67D391";
      } else {
        status = "待确认";
        color = "#FFCC66";
      }
      children.push(textNode(status, "title", color, "bold"));
      children.push(textNode(result.reason, "caption", "#E6EAF0"));
      if (result.restriction) {
        children.push(textNode(`${weekdayCN(date)}限行尾号：${result.restriction}`, "caption", "#D7DCE2"));
      }
      children.push({ type: "spacer", length: 5 });
    };
    addResult("今天", today, todayResult);
    addResult("明天", tomorrow, tomorrowResult);
    children.push(textNode("限行时段：工作日 7:00–20:00；五环路以内（不含五环路）。", "caption", "#AEB8C5"));
  }

  children.push(textNode("节假日数据：timor.tech · 轮换表：北京市政府公告", "caption", "#8793A3"));

  return {
    type: "widget",
    children,
    backgroundColor: "#172433",
    padding: 14,
    gap: 4,
    refreshAfter: new Date(Date.now() + 30 * 60 * 1000).toISOString()
  };
};
