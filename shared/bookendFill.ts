// The Pōstify editor's Intro and Outro (22 Dec 2026, Andrew via PM: "if the intro/outro toggle is on in settings show the
// intro/outro already done in the postify"). What opens in each tile, and what the Length line adds. Pure, so it can be tested.

/** What the show has saved for each end (null: nothing for that end). */
export interface ShowEnds<T> { intro: T | null; outro: T | null }
/** A saved edit draft's ends; introOff / outroOff mean the person took that end off this episode. */
export interface DraftEnds<T> { intro: T | null; outro: T | null; introOff?: boolean; outroOff?: boolean }

/**
 * Which ends to set when the editor opens. A new episode (no draft) opens with both of the show's. A saved draft keeps
 * whatever it has; an end that is empty and wasn't removed on purpose is filled from the show (a draft saved before the
 * tiles filled themselves, or before the show's answer came back, must not keep them empty for good).
 */
export function endsToFill<T>(draft: DraftEnds<T> | null, show: ShowEnds<T>): { intro?: T | null; outro?: T | null } {
  if (!draft) return { intro: show.intro, outro: show.outro };
  return {
    ...(!draft.intro && !draft.introOff && show.intro ? { intro: show.intro } : {}),
    ...(!draft.outro && !draft.outroOff && show.outro ? { outro: show.outro } : {}),
  };
}

/** The Length line's extra: the seconds the intro and outro add (only those whose length is known), and the words that name them. */
export function addedLength(introSec?: number | null, outroSec?: number | null): { sec: number; note: string } {
  const i = introSec && introSec > 0 ? introSec : 0;
  const o = outroSec && outroSec > 0 ? outroSec : 0;
  return { sec: i + o, note: i && o ? " with intro and outro" : i ? " with intro" : o ? " with outro" : "" };
}
