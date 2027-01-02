"use client";

import { useCallback, useEffect, useState } from "react";
import * as s from "@/components/styles";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { RegistrationAdminView, RegistrationStatus, ReviewedRegistration } from "@/lib/registration";
import { card, errorBox, field, formatTime, hint, input, messageOf, RatingText, request, StatusTag } from "./shared";

const filters = { all: "全部", pending: "待审核", reviewed: "已审核" };
type Filter = keyof typeof filters;
const matches = (filter: Filter, status: RegistrationStatus) => filter === "all" || (filter === "pending") === (status === "pending");

type Send = (action: Record<string, unknown>) => Promise<boolean>;

/** `datetime-local` works in the organizer's own time zone, like every time shown on the page. */
function localInput(iso: string | null) {
  if (!iso) return "";
  const time = new Date(iso);
  return new Date(time.getTime() - time.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

export default function RegistrationAdmin({ path, onSettings }: { path: string; onSettings: () => Promise<void> }) {
  const url = path + "/registrations";
  const [data, setData] = useState<RegistrationAdminView | null>(null);
  const [filter, setFilter] = useState<Filter>("all");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const load = useCallback(async (signal?: AbortSignal) => {
    try {
      const next = await request<RegistrationAdminView>(url, undefined, signal);
      if (!signal?.aborted) setData(next);
      return true;
    } catch (cause) { if (!signal?.aborted) setError(messageOf(cause)); return false; }
  }, [url]);
  useEffect(() => {
    const controller = new AbortController();
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);
  const send: Send = async action => {
    setBusy(true); setError("");
    try {
      setData(await request<RegistrationAdminView>(url, action));
      if (action.type === "settings") await onSettings();
      return true;
    } catch (cause) { await load(); setError(messageOf(cause)); return false; }
    finally { setBusy(false); }
  };
  const count = (status: RegistrationStatus) => data?.registrations.filter(entry => entry.status === status).length ?? 0;

  return <section className="mt-12 pt-8 border-t-2 border-line" aria-labelledby="registration-admin">
    <div className={s.sectionHeading}><h2 id="registration-admin" className={s.sectionTitle}>报名管理</h2>
      <button className={s.textButton} disabled={busy} onClick={() => { setError(""); void load(); }}>刷新</button></div>
    {error && <p className={`${errorBox} mb-4`} role="alert">{error}</p>}
    {!data ? !error && <p role="status" className={hint}>正在读取报名列表…</p> : <>
      <Settings key={data.settingsVersion} data={data} busy={busy} send={send} />
      <p className="mt-8 mb-3 text-[13px] text-muted-foreground">共 {data.registrations.length} 人：待审核 {count("pending")}，已通过 {count("approved")}，未通过 {count("rejected")}</p>
      {data.registrations.length === 0 ? <p className={s.emptyLive}>还没有人报名。</p>
        : <>
          <Tabs value={filter} onValueChange={value => setFilter(value as Filter)} className="mb-3"><TabsList aria-label="按审核状态筛选" className="h-11!">
            {Object.entries(filters).map(([value, label]) => <TabsTrigger key={value} value={value} className="px-4">{label}</TabsTrigger>)}
          </TabsList></Tabs>
          {!data.registrations.some(entry => matches(filter, entry.status)) && <p className={s.emptyLive} role="status">没有{filters[filter]}的报名。</p>}
          {/* Filtered entries are hidden, not removed, so a message being written survives switching. */}
          <ul className="grid gap-3 list-none p-0 m-0">{data.registrations.map(entry => <Entry key={entry.userId + entry.version} entry={entry}
            hidden={!matches(filter, entry.status)} busy={busy} send={send} />)}</ul>
        </>}
    </>}
  </section>;
}

function Settings({ data, busy, send }: { data: RegistrationAdminView; busy: boolean; send: Send }) {
  const { settings } = data;
  const [open, setOpen] = useState(settings.open);
  const [closesAt, setClosesAt] = useState(localInput(settings.closesAt));
  const [notice, setNotice] = useState(settings.notice);
  const [code, setCode] = useState(settings.code);
  return <form className={`${card} grid gap-4`} onSubmit={event => {
    event.preventDefault();
    void send({ type: "settings", version: data.settingsVersion, open, closesAt: closesAt ? new Date(closesAt).toISOString() : null, notice, code });
  }}>
    <h3 className="text-[16px]">报名设置</h3>
    <label className="flex items-center gap-2.5 min-h-11 text-[14px]"><input type="checkbox" className="size-4" checked={open} disabled={busy} onChange={e => setOpen(e.target.checked)} />开放报名</label>
    <label className={field}>报名码（只在赛事群公布，4～40 字）<input className={input} minLength={4} maxLength={40} autoComplete="off" spellCheck={false} value={code} disabled={busy} onChange={e => setCode(e.target.value)} />
      <span className={hint}>{code.trim() ? "新报名须填写，不区分大小写。更换后不影响已报名的选手。" : "留空时，任何 OurTaiko 账号都能报名。"}</span></label>
    <label className={field}>截止时间（选填，按你设备的时区）<input className={input} type="datetime-local" value={closesAt} disabled={busy} onChange={e => setClosesAt(e.target.value)} /></label>
    <label className={field}>报名说明（公开显示，不要写报名码）<textarea className={input} rows={3} maxLength={500} value={notice} disabled={busy} onChange={e => setNotice(e.target.value)} /></label>
    <div><button className={s.primaryButton} disabled={busy} type="submit">保存设置</button></div>
  </form>;
}

function Entry({ entry, hidden, busy, send }: { entry: ReviewedRegistration; hidden: boolean; busy: boolean; send: Send }) {
  const [reviewNote, setReviewNote] = useState(entry.reviewNote);
  const review = (change: Partial<Pick<ReviewedRegistration, "status">>) => void send({
    type: "review", userId: entry.userId, version: entry.version, status: entry.status, reviewNote, ...change,
  });
  const name = entry.nickname ?? "昵称无法获取";
  return <li hidden={hidden} className="p-5 bg-card border border-line rounded-[12px] text-[14px] wrap-anywhere mobile:p-4">
    <div className="flex items-start justify-between gap-3">
      <div className="min-w-0"><b className="text-[16px]">{name}</b>
        <p className={hint}>账号 ID：{entry.userId} · 报名于 {formatTime(entry.createdAt)}</p></div>
      <StatusTag status={entry.status} />
    </div>
    <p className="mt-2">Rating：<RatingText rating={entry.rating} />{entry.rating && <span className={`${hint} block`}>有效成绩 {entry.rating.sampleCount} 首 · 获取于 {formatTime(entry.rating.fetchedAt)}{entry.rating.scoresUpdatedAt && ` · 成绩更新于 ${formatTime(entry.rating.scoresUpdatedAt)}`}</span>}</p>
    {entry.note && <p className="mt-2 whitespace-pre-line">备注：{entry.note}</p>}
    <label className={`${field} mt-3`}>给选手的留言（选填）<input className={input} maxLength={200} value={reviewNote} disabled={busy} onChange={e => setReviewNote(e.target.value)} /></label>
    <div className="flex flex-wrap gap-3 mt-3">
      {entry.status !== "approved" && <button className={s.primaryButton} disabled={busy} aria-label={`通过 ${name} 的报名`} onClick={() => review({ status: "approved" })}>通过</button>}
      {entry.status !== "rejected" && <button className={s.secondaryButton} disabled={busy} aria-label={`不通过 ${name} 的报名`} onClick={() => review({ status: "rejected" })}>不通过</button>}
      {entry.status !== "pending" && <button className={s.textButton} disabled={busy} onClick={() => review({ status: "pending" })}>退回待审核</button>}
      {reviewNote !== entry.reviewNote && <button className={s.textButton} disabled={busy} onClick={() => review({})}>只保存留言</button>}
    </div>
  </li>;
}
