import type { Registration, RegistrationStatus, SakuraRating } from "@/lib/registration";
import { cn } from "@/lib/utils";

export const card = "p-7 bg-card border border-line shadow-[0_3px_0_#e7dfd4] rounded-[15px] mobile:p-5";
export const field = "grid gap-1.5 text-[13px]";
export const input = "w-full min-h-11 bg-card border border-line py-2.5 px-3 rounded-[8px] text-[14px] phone:text-[16px]";
export const hint = "text-[12px] text-muted-foreground leading-[1.7]";
export const errorBox = "p-3.5 bg-[#fff0ef] text-[#b0352c] rounded-[10px] text-[13px] wrap-anywhere";
/** Where players change the nickname shown with their entry. */
export const nicknamePage = "https://sso.ourtaiko.org/profile/";
/** Pages Viewer keeps for sign-up; each returns there after its own login. */
export const viewerPages = {
  link: "https://viewer.sakura-bot.cn/account/ourtaiko/link",
  consent: "https://viewer.sakura-bot.cn/account/ourtaiko/rating",
  bindings: "https://viewer.sakura-bot.cn/account/profile#account-bindings",
};

const dateTime = new Intl.DateTimeFormat("zh-CN", { dateStyle: "medium", timeStyle: "short" });
export const formatTime = (value: string) => dateTime.format(new Date(value));

const statuses: Record<RegistrationStatus, [label: string, style: string]> = {
  pending: ["待审核", "bg-soft-yellow text-ink"],
  approved: ["已通过", "bg-soft-blue text-taiko-blue"],
  rejected: ["未通过", "bg-accent text-primary"],
};
export function StatusTag({ status }: { status: RegistrationStatus }) {
  const [label, style] = statuses[status];
  return <span className={cn("shrink-0 rounded-[6px] py-0.5 px-2 text-[12px] font-semibold", style)}>{label}</span>;
}

const sources: Record<SakuraRating["source"], string> = { sync: "Sakura 同步成绩", manual: "Sakura 手动录入成绩" };
export function RatingText({ rating }: { rating: Registration["rating"] }) {
  if (!rating) return <span className="text-muted-foreground">待获取</span>;
  return <span><b className="tabular-nums" title={String(rating.value)}>{rating.value.toFixed(2)}</b>
    <span className="ml-2 text-[12px] text-muted-foreground">{sources[rating.source]}</span></span>;
}

export async function request<T>(url: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  const response = await fetch(url, { cache: "no-store", signal, ...(body === undefined ? {} : {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  }) });
  const result = await response.json() as T & { error?: string };
  if (!response.ok) throw new Error(result.error || "操作失败，请重试。");
  return result;
}
export const messageOf = (cause: unknown) => cause instanceof Error ? cause.message : "连接失败，请重试。";
