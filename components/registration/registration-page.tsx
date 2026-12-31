"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { ArrowLeft, CalendarDays, ClipboardList } from "lucide-react";
import AccountLink from "@/components/account-link";
import { useSSO } from "@/components/auth/sso-context";
import { useTournamentAccess } from "@/components/auth/use-tournament-access";
import SiteBrand from "@/components/site-brand";
import SiteFooter from "@/components/site-footer";
import * as s from "@/components/styles";
import type { RegistrationView } from "@/lib/registration";
import { tournamentApiPath, type TournamentEntry } from "@/lib/tournaments";
import RegistrationAdmin from "./registration-admin";
import RegistrationForm from "./registration-form";
import { card, errorBox, formatTime, messageOf, request } from "./shared";

export default function RegistrationPage({ event }: { event: TournamentEntry }) {
  const path = tournamentApiPath(event.id);
  const { user, loading: signingIn, error: sessionError, login } = useSSO();
  const { canManage } = useTournamentAccess(event.id);
  const userId = user?.id ?? null;
  const [loaded, setLoaded] = useState<{ userId: string | null; view: RegistrationView } | null>(null);
  const [error, setError] = useState("");
  const load = useCallback(async (signal?: AbortSignal) => {
    try {
      const view = await request<RegistrationView>(path + "/registration", undefined, signal);
      if (!signal?.aborted) { setLoaded({ userId, view }); setError(""); }
    } catch (cause) { if (!signal?.aborted) setError(messageOf(cause)); }
  }, [path, userId]);
  useEffect(() => {
    if (signingIn) return;
    const controller = new AbortController();
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load(controller.signal);
    return () => controller.abort();
  }, [signingIn, load]);
  // Never show one account's entry to the next one on a shared device.
  const view = loaded?.userId === userId ? loaded.view : null;

  return <>
    <header className={s.topbar}><div className={s.topbarInner}><SiteBrand /><AccountLink returnTo={`${event.href}/register`} /></div></header>
    <main className={s.container}>
      <div className="max-w-[760px] mx-auto">
        <section className="pt-12 pb-8 mobile:py-7">
          <p className={s.eventKicker}>REGISTRATION</p>
          <h1 className={s.eventTitle}>{event.name} · 报名</h1>
          <div className={s.eventDetails}>
            <span className={s.eventDetail}><CalendarDays size={16} />{event.displayDate}</span>
            {view?.accepting && view.closesAt && <span className={s.eventDetail}><ClipboardList size={16} />报名截止：{formatTime(view.closesAt)}</span>}
          </div>
          <Link className={s.textButton} href={event.href}><ArrowLeft size={14} />返回赛事</Link>
        </section>
        {error && <div className={errorBox} role="alert"><p>{error}</p><button className={s.textButton} onClick={() => void load()}>重新加载</button></div>}
        {!view ? !error && <p role="status" className="text-muted-foreground text-[14px]">正在读取报名信息…</p> : <>
          {view.notice && <p className="mb-5 whitespace-pre-line text-[14px] leading-[1.9] wrap-anywhere">{view.notice}</p>}
          {!view.accepting && <p className={s.emptyLive} role="status">{view.ended ? "赛事已结束，不再接受报名。" : view.open ? "报名已截止。" : "报名尚未开放。"}</p>}
          {!user && view.accepting && <section className={card}>
            <h2 className={s.sectionTitle}>登录后报名</h2>
            <p className={s.formHelp}>报名需要 OurTaiko 账号，每个账号在本赛事只能报名一次，参赛昵称就是账号的昵称。{view.codeRequired && "请先准备好主办方在赛事群公布的报名码。"}</p>
            {sessionError && <p className={errorBox} role="alert">{sessionError}</p>}
            <button className={s.primaryButton} onClick={() => login()}>使用 OurTaiko 登录</button>
          </section>}
          {user && (view.accepting || view.mine) && <RegistrationForm key={user.id} path={path} view={view}
            nickname={user.name} onChange={next => setLoaded({ userId, view: next })} onStale={() => load()} />}
        </>}
        {canManage && view && !view.ended && <RegistrationAdmin key={userId} path={path} onSettings={() => load()} />}
        <SiteFooter />
      </div>
    </main>
  </>;
}
