// Verified travel notes beyond the airlines (PM, 28 Nov 2026: additions-28nov.json, checked on tsa.gov,
// americanforcestravel.com, militaryonesource.mil and flyfrontier.com). For the Travel Benefits Hub. TSA's wording is
// deliberately narrow: keep it exactly, and never widen "disabled veterans" or say veterans in general get PreCheck.

export type TravelNoteItem = { who: string; what: string; proof: string };
export type TravelNote = { title: string; items: TravelNoteItem[]; caveat: string; sources: string[]; last_verified: string };

export const TSA_PRECHECK: TravelNote = {
  title: "TSA PreCheck",
  items: [
    {
      who: "Uniformed service members: active duty, all Reserve components, Army and Air National Guard, Coast Guard and Coast Guard Reserve, USPHS and NOAA Corps, academy students, plus DoD civilians (civilians opt in at ID Card Office Online)",
      what: "Free",
      proof: "Your DoD ID number as your Known Traveler Number",
    },
    {
      who: "Spouses of currently serving members",
      what: "$25 off enrollment or renewal, through CLEAR, IDEMIA or Telos",
      proof: "DoD/Uniformed Services ID showing 'Spouse'",
    },
    {
      who: "Military survivor (Gold Star) families: spouse, parent, child or sibling, including deaths from a service-connected cause after separation",
      what: "Free",
      proof: "A TAPS letter or TSA acknowledgement form",
    },
    {
      who: "Veterans enrolled in VA health care with service-connected permanent blindness, or who use a VA-issued wheelchair or prosthetic limb (VETS Safe Travel Act)",
      what: "Free for 5 years, renewable free",
      proof: "The fee-waiver letter on VA.gov, at CLEAR or IDEMIA only (Telos can't waive it)",
    },
  ],
  caveat:
    "The benefit stops when you leave DoD, so retirees and separating members must enroll and pay. No PreCheck benefit for veterans in general; TSA offers military front-of-line lanes at about 30 airports for service members, veterans and immediate family.",
  sources: [
    "https://www.tsa.gov/travel/travel-tips/military-community",
    "https://www.tsa.gov/precheck/military/military-travelers",
    "https://www.tsa.gov/precheck/military/spouse",
    "https://www.tsa.gov/precheck/military/survivor-families",
    "https://www.tsa.gov/precheck/military/vets-safe",
  ],
  last_verified: "2026-11-28",
};

export const AMERICAN_FORCES_TRAVEL: TravelNote = {
  title: "American Forces Travel",
  items: [
    {
      who: "Active military, Guard or Reserve, Coast Guard, retired military and all eligible MWR patrons, including eligible family members and DoW appropriated and nonappropriated-fund civilians",
      what: "DoD's official leisure travel site (run with Priceline)",
      proof: "Sign in on the site",
    },
    {
      who: "Honorably discharged veterans",
      what: "The same site",
      proof: "Verified on the site against DEERS, with VetVerify as the fallback",
    },
  ],
  caveat:
    "Families means eligible family members of MWR patrons (dependents of serving or retired members), not veterans' families in general. General discharges and the 2020 expansion (Purple Heart recipients, former POWs, service-connected disabled veterans, VA-approved caregivers) appear only in second-hand sources; official pages say 'honorably discharged'.",
  sources: [
    "https://www.americanforcestravel.com/",
    "https://www.militaryonesource.mil/recreation-travel-shopping/travel-lodging/american-forces-travel-discounts/",
    "https://www.militaryonesource.mil/recreation-travel-shopping/travel-lodging/american-forces-travel/",
  ],
  last_verified: "2026-11-28",
};

/** Which IDs prove status, where an airline names them. Airlines that don't name any say "Not stated" in MILITARY_CLAIM. */
export const IDS_ACCEPTED: Record<string, { ids: string; where: string; source: string; last_verified: string }> = {
  F9: { ids: "ID.me ('Sign in with ID.me' on the Traveler Information page); no CAC-at-the-airport alternative named", where: "Frontier mobile app: at booking, in Manage My Booking or at check-in", source: "https://faq.flyfrontier.com/help/military-personnel-bags", last_verified: "2026-11-28" },
  G4: { ids: "CAC, Uniformed Services ID, DD Form 2, DD-214, DD Form 2765, a veteran ID card, or a driver's license with a veteran designation; spouses DD Form 1173 or 1173-1; children under 10 none", where: "At the airport, by an agent", source: "https://www.allegiantair.com/military-discount", last_verified: "2026-11-28" },
  "9K": { ids: "Military or Dependent ID", where: "Not stated", source: "https://www.capeair.com/baggage/", last_verified: "2026-11-28" },
  AC: { ids: "Valid military identification; Air Canada doesn't list which U.S. IDs it accepts", where: "To an Air Canada agent at the airport", source: "https://www.aircanada.com/us/en/aco/home/plan/baggage/checked.html", last_verified: "2026-11-28" },
};
