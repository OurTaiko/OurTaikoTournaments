import type { ReactNode } from "react";
import Link from "next/link";
import { ArrowLeft, ArrowRight, CalendarDays, MapPin } from "lucide-react";
import AccountLink from "@/components/account-link";
import SiteBrand from "@/components/site-brand";
import SiteFooter from "@/components/site-footer";
import TournamentOrganizers from "@/components/tournament-organizers";
import * as s from "@/components/styles";
import type { TournamentEntry } from "@/lib/tournaments";

/** Page of an event that only takes sign-ups so far; replaced once its format is decided. */
export default function UpcomingEvent({ event, time, venue, children }: { event: TournamentEntry; time: string; venue: string; children: ReactNode }) {
  return <>
    <header className={s.topbar}><div className={s.topbarInner}><SiteBrand /><AccountLink returnTo={event.href} /></div></header>
    <main className={s.container}>
      <div className="max-w-[760px] mx-auto">
        <section className="pt-12 pb-8 mobile:py-7">
          <p className={s.eventKicker}>{event.series.toUpperCase()}</p>
          <h1 className={s.eventTitle}>{event.name}</h1>
          <div className={s.eventDetails}>
            <span className={s.eventDetail}><CalendarDays size={16} />{event.displayDate} {time}</span>
            <span className={s.eventDetail}><MapPin size={16} className="shrink-0" />{venue}</span>
          </div>
          <TournamentOrganizers tournamentId={event.id} />
          <p className="my-6 text-[15px] leading-[1.9]">{event.description}</p>
          <Link className={s.primaryButton} href={`${event.href}/register`}>前往报名<ArrowRight size={16} /></Link>
        </section>
        {children}
        <Link className={s.textButton} href="/"><ArrowLeft size={14} />全部赛事</Link>
        <SiteFooter />
      </div>
    </main>
  </>;
}
