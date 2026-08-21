export interface ParsedTask { title: string; due_date: string | null; due_time: string | null }
const pad = (n: number) => String(n).padStart(2, "0");
const dateString = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

export function parseNaturalTask(raw: string): ParsedTask {
  let title = raw.trim();
  let date: Date | null = null;
  let time: string | null = null;
  const now = new Date();
  const shift = (days: number) => { const d = new Date(now); d.setDate(d.getDate() + days); return d; };

  if (/后天/.test(title)) { date = shift(2); title = title.replace("后天", ""); }
  else if (/明天|明日/.test(title)) { date = shift(1); title = title.replace(/明天|明日/, ""); }
  else if (/今天|今日|今晚/.test(title)) { date = shift(0); title = title.replace(/今天|今日|今晚/, ""); if (/今晚/.test(raw)) time = "19:00"; }

  const week = title.match(/(?:下周|下星期)([一二三四五六日天])/);
  const current = now.getDay() || 7;
  if (week) { const target = "一二三四五六日".indexOf(week[1]) + 1; date = shift(7 - current + target); title = title.replace(week[0], ""); }
  else {
    const w = title.match(/(?:周|星期)([一二三四五六日天])/);
    if (w) { const target = "一二三四五六日".indexOf(w[1]) + 1; let delta = target - current; if (delta <= 0) delta += 7; date = shift(delta); title = title.replace(w[0], ""); }
  }

  const explicitDate = title.match(/(?:(\d{4})年)?(\d{1,2})月(\d{1,2})日?/);
  if (explicitDate) { date = new Date(Number(explicitDate[1] || now.getFullYear()), Number(explicitDate[2]) - 1, Number(explicitDate[3])); title = title.replace(explicitDate[0], ""); }

  const colon = title.match(/(?:上午|下午|晚上)?\s*(\d{1,2})[:：](\d{2})/);
  const cn = title.match(/(上午|下午|晚上)?\s*([一二三四五六七八九十两\d]{1,3})点(?:([一二三四五六七八九十\d]{1,2})分?|半)?/);
  if (colon) { let h = Number(colon[1]); if (/下午|晚上/.test(colon[0]) && h < 12) h += 12; time = `${pad(h)}:${colon[2]}`; title = title.replace(colon[0], ""); }
  else if (cn) {
    const map: Record<string, number> = { 一:1, 二:2, 两:2, 三:3, 四:4, 五:5, 六:6, 七:7, 八:8, 九:9, 十:10 };
    let h = Number(cn[2]) || (cn[2].startsWith("十") ? 10 + (map[cn[2][1]] || 0) : map[cn[2]]) || 0;
    if ((cn[1] === "下午" || cn[1] === "晚上") && h < 12) h += 12;
    const minute = cn[3] === "半" ? 30 : (Number(cn[3]) || map[cn[3] || ""] || 0);
    time = `${pad(h)}:${pad(minute)}`; title = title.replace(cn[0], "");
  }

  return { title: title.replace(/\s+/g, " ").trim() || raw.trim(), due_date: date ? dateString(date) : null, due_time: time };
}

export const localDate = () => dateString(new Date());
export function relativeDate(value: string | null) {
  if (!value) return "";
  const today = new Date(`${localDate()}T00:00:00`); const target = new Date(`${value}T00:00:00`);
  const days = Math.round((target.getTime() - today.getTime()) / 86400000);
  if (days === 0) return "今天"; if (days === 1) return "明天"; if (days === -1) return "昨天";
  return `${target.getMonth() + 1}月${target.getDate()}日`;
}
