"use client";

import { useState } from "react";
import * as s from "@/components/styles";
import type { RegistrationView } from "@/lib/registration";
import { card, errorBox, field, formatTime, hint, input, messageOf, RatingText, request, StatusTag, viewerPages } from "./shared";

export default function RegistrationForm({ path, view, defaultName, onChange, onStale }: {
  path: string; view: RegistrationView; defaultName: string;
  onChange: (view: RegistrationView) => void; onStale: () => Promise<void>;
}) {
  const { mine, groups, accepting } = view;
  const needsCode = view.codeRequired && !mine;
  const [code, setCode] = useState("");
  const [draft, setDraft] = useState<{ name: string; group: string; note: string } | null>(null);
  const [asking, setAsking] = useState<"rating" | "withdraw" | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const editing = accepting ? draft ?? (mine ? null : { name: defaultName, group: "", note: "" }) : null;

  async function send(action: Record<string, unknown>) {
    setBusy(true); setError("");
    try {
      onChange(await request<RegistrationView>(path + "/registration", { version: mine?.version ?? null, ...action }));
      setDraft(null); setAsking(null); setCode("");
    } catch (cause) { setError(messageOf(cause)); await onStale(); }
    finally { setBusy(false); }
  }

  if (editing) return <form className={`${card} grid gap-4`} onSubmit={event => {
    event.preventDefault();
    void send({ type: "submit", name: editing.name, group: groups.length ? editing.group : null, note: editing.note, ...(needsCode && { code }) });
  }}>
    <h2 className={s.sectionTitle}>{mine ? "修改报名" : "填写报名"}</h2>
    {needsCode && <label className={field}>报名码（由主办方在赛事群公布）<input className={input} required maxLength={40} autoComplete="off" autoCapitalize="characters" spellCheck={false} value={code} disabled={busy} onChange={e => setCode(e.target.value)} /></label>}
    <label className={field}>参赛名<input className={input} required maxLength={60} value={editing.name} disabled={busy} onChange={e => setDraft({ ...editing, name: e.target.value })} /></label>
    {groups.length > 0 && <fieldset className="grid gap-2 border-0 p-0 m-0 min-w-0" disabled={busy}>
      <legend className="text-[13px] mb-1.5 p-0">参赛组别</legend>
      <div className="flex flex-wrap gap-2.5">{groups.map(group => <label key={group} className="flex items-center gap-2 min-h-11 px-4 border border-line rounded-[8px] text-[14px] cursor-pointer has-[:checked]:border-taiko-blue has-[:checked]:bg-soft-blue">
        <input type="radio" name="group" required value={group} checked={editing.group === group} onChange={() => setDraft({ ...editing, group })} />{group}</label>)}</div>
    </fieldset>}
    <label className={field}>备注（选填，仅主办方可见）<textarea className={input} rows={3} maxLength={200} value={editing.note} disabled={busy} onChange={e => setDraft({ ...editing, note: e.target.value })} /></label>
    <p className={hint}>{mine ? "修改后需要主办方重新审核。" : "Rating 不用填写，提交报名后从 Sakura Taiko Viewer 获取。"}</p>
    {error && <p className={errorBox} role="alert">{error}</p>}
    <div className="flex flex-wrap gap-3">
      <button className={s.primaryButton} disabled={busy} type="submit">{busy ? "正在提交…" : mine ? "保存修改" : "提交报名"}</button>
      {mine && <button className={s.secondaryButton} disabled={busy} type="button" onClick={() => { setDraft(null); setError(""); }}>取消</button>}
    </div>
  </form>;
  if (!mine) return null;

  const row = "grid grid-cols-[84px_minmax(0,1fr)] gap-3 py-3 border-b border-line text-[14px] wrap-anywhere";
  return <section className={`${card} mt-5`} aria-labelledby="my-registration">
    <div className="flex items-center justify-between gap-3 mb-2"><h2 id="my-registration" className={s.sectionTitle}>我的报名</h2><StatusTag status={mine.status} /></div>
    <dl className="m-0 [&_dd]:m-0 [&_dt]:text-muted-foreground">
      <div className={row}><dt>参赛名</dt><dd>{mine.name}</dd></div>
      {mine.group && <div className={row}><dt>组别</dt><dd>{mine.group}</dd></div>}
      <div className={row}><dt>Rating</dt><dd><RatingText rating={mine.rating} />{mine.rating && <span className={`${hint} block`}>获取于 {formatTime(mine.rating.fetchedAt)}</span>}</dd></div>
      {mine.note && <div className={row}><dt>备注</dt><dd className="whitespace-pre-line">{mine.note}</dd></div>}
      {mine.reviewNote && <div className={row}><dt>主办方留言</dt><dd className="whitespace-pre-line">{mine.reviewNote}</dd></div>}
    </dl>
    {error && <p className={`${errorBox} mt-4`} role="alert">{error}</p>}
    {accepting && (asking === "rating" ? <div className="mt-5 p-4 rounded-[10px] bg-soft-blue text-[13px] leading-[1.8]">
      <p>将读取你在 Sakura Taiko Viewer 当前绑定的鼓众 ID 的综合 rating（A · 完整原始 V2），用于本赛事的选手资料和先攻判断。参赛后会随选手资料公开显示。</p>
      <p>只保存 rating、成绩来源、有效成绩数和时间，不读取成绩明细，之后也不会自动更新。{mine.status !== "pending" && "重新获取后需要主办方再次审核。"}</p>
      <p className="mt-3 font-semibold">第一次使用，请先在 Viewer 完成：</p>
      <ol className="m-0 pl-5 list-decimal [&_a]:underline [&_a]:underline-offset-4">
        <li><a href={viewerPages.link} target="_blank" rel="noreferrer">关联报名用的 OurTaiko 账号</a></li>
        <li><a href={viewerPages.consent} target="_blank" rel="noreferrer">允许 OurTaiko 读取 rating</a></li>
        <li><a href={viewerPages.bindings} target="_blank" rel="noreferrer">绑定鼓众 ID</a></li>
      </ol>
      <div className="flex flex-wrap gap-3 mt-3">
        <button className={s.primaryButton} disabled={busy} onClick={() => void send({ type: "rating" })}>{busy ? "正在获取…" : "同意并获取"}</button>
        <button className={s.secondaryButton} disabled={busy} onClick={() => setAsking(null)}>取消</button>
      </div>
    </div> : asking === "withdraw" ? <div className="mt-5 p-4 rounded-[10px] bg-accent text-[13px] leading-[1.8]">
      <p>撤回会删除这份报名资料。截止前可以重新报名{view.codeRequired && "，需要再次填写报名码"}。</p>
      <div className="flex flex-wrap gap-3 mt-3">
        <button className={s.primaryButton} disabled={busy} onClick={() => void send({ type: "withdraw" })}>{busy ? "正在撤回…" : "确认撤回"}</button>
        <button className={s.secondaryButton} disabled={busy} onClick={() => setAsking(null)}>取消</button>
      </div>
    </div> : <>
      <div className="flex flex-wrap items-center gap-3 mt-5">
        {view.ratingAvailable && <button className={s.primaryButton} disabled={busy} onClick={() => { setError(""); setAsking("rating"); }}>{mine.rating ? "重新获取 rating" : "从 Sakura 获取 rating"}</button>}
        <button className={s.secondaryButton} disabled={busy} onClick={() => { setError(""); setDraft({ name: mine.name, group: mine.group ?? "", note: mine.note }); }}>修改报名</button>
        <button className={s.textButton} disabled={busy} onClick={() => { setError(""); setAsking("withdraw"); }}>撤回报名</button>
      </div>
      {!view.ratingAvailable && !mine.rating && <p className={`${hint} mt-3`}>从 Sakura 获取 rating 的功能尚未开放，开放后回到这里获取即可，不影响报名。</p>}
    </>)}
  </section>;
}
