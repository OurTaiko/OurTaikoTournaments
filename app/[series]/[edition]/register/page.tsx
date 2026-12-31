import type { Metadata } from "next";
import { notFound } from "next/navigation";
import RegistrationPage from "@/components/registration/registration-page";
import { tournamentDefinition } from "@/lib/tournament-scope";
import { tournaments } from "@/lib/tournaments";

type Props = { params: Promise<{ series: string; edition: string }> };

export function generateStaticParams() {
  return tournaments.map(event => ({ series: event.seriesSlug, edition: event.edition }));
}

function eventFor(series: string, edition: string) {
  const event = tournaments.find(event => event.seriesSlug === series && event.edition === edition);
  if (!event) notFound();
  // Directory entries alone never enable an unregistered tournament backend.
  tournamentDefinition(event.id);
  return event;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { series, edition } = await params;
  return { title: `报名 · ${eventFor(series, edition).name}`, description: "赛事报名" };
}

export default async function Register({ params }: Props) {
  const { series, edition } = await params;
  return <RegistrationPage event={eventFor(series, edition)} />;
}
