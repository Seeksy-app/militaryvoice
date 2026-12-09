/**
 * Military airfares and perks (Travel page, Andrew 26 Nov 2026: "Yes, build it"). Researched from each airline's own
 * pages (third-party sources only where noted), verified 2026-11-25 and rechecked 2026-11-26 against the PM's
 * audit (exports/military-fares/fares-audit-26nov.md; United couldn't be rechecked, so it's "medium" now). Not
 * booking advice: prices and rules change. Recheck Southwest after 1 Jan 2027 and Breeze after 4 Dec 2026.
 * 28 Nov 2026 (PM, verified on official pages: exports/military-fares/additions-28nov.json): Cape Air, Air Canada and
 * Lufthansa Group (low confidence) added; American's Admirals Club, Delta Vacations, Alaska and the Allegiant/Sun
 * Country merger corrected. Recheck Delta Vacations after 1 Jan 2027 and Sun Country when the FAA single certificate lands.
 * The flight search attaches the row for each airline it finds; `callDesk` below is where "Have us call" rings.
 */
export type MilitaryEligibility = "active_duty" | "reserve" | "national_guard" | "dependents" | "veterans" | "retirees";
export type MilitaryFareQuick = {
  active_duty_fare: string;
  veteran_fare: string;
  veteran_free_bags: string;
  active_duty_bags_personal: string;
  status: string;
};
export type MilitaryAirline = {
  airline: string;
  /** Two-letter code, as in flight numbers ("DL 123"). Empty for SATO/DTS. */
  iata: string;
  military_fares: "yes" | "no" | "unclear";
  military_fare_details: string;
  eligible: MilitaryEligibility[];
  veterans_note: string;
  verification: string;
  bags_leisure: string;
  bags_orders: string;
  other_perks: string;
  /** Whether the perk combines with sales, promotions or points, from the airline's own pages; "Not stated." when they don't say. */
  stacking: string;
  how_to_book: string;
  booking_url: string;
  sources: string[];
  confidence: "high" | "medium" | "low";
  last_verified: string;
  quick: MilitaryFareQuick;
};
export const MILITARY_FARES_VERIFIED = "2026-11-28";
export const MILITARY_AIRLINES: MilitaryAirline[] = [
  {
    "airline": "Delta Air Lines",
    "iata": "DL",
    "military_fares": "yes",
    "military_fare_details": "Delta's own pages say active-duty members get 'recognition and savings not available to civilian customers' and that there is 'a military discount on flights', but they give no percentage. You can't book it online. The current overview page says to 'message us or view worldwide phone numbers'. Delta's agency page (pro.delta.com, 2026) says to contact Delta Reservations at 800-221-1212 for government or active-duty military fares. 800-325-1771 (the old Military and Government Desk, M-F 8:30a-5:30p ET) is a legacy number that survives only on a retired page that redirects. Families of war-injured service members get discounted Medical Emergency fares at 800-221-1212. [Source: delta.com. Military.com gives 1-800-221-1212 for booking.]",
    "eligible": [
      "active_duty"
    ],
    "veterans_note": "Nothing. Every Delta military page is limited to 'active members' of the Army, Marine Corps, Navy, Air Force, Space Force and Coast Guard. There's no veteran fare, bag perk or WeSalute flight discount. [Delta pages + military.com, which also says the page covers active duty only]",
    "verification": "Not stated on Delta's pages. In practice this is a military ID at check-in, plus orders for the orders allowance. Delta Vacations' military offer verifies with a military email address (deltavacations.com/military).",
    "bags_leisure": "Active members on personal travel (delta.com military baggage page): Main/Comfort (incl. Basic): 2 free at 50 lb. Premium Select: 3 free at 50 lb. First/Delta One: 3 free at 70 lb. 62 linear in max. Applies to Delta-marketed tickets, including flights operated by Aeromexico, Air France, KLM, Korean Air and Virgin Atlantic.",
    "bags_orders": "5 free bags in every cabin, up to 80 linear in and under 100 lb each (delta.com). Subject to embargoes and regional weight limits.",
    "other_perks": "Early boarding for active duty. Delta Vacations military discount: $25 (packages under $1,500), $75 ($1,500-3,999), $125 ($4,000-6,999) or $200 ($7,000+) off per booking, taken off the hotel and car, not the airfare. For active-duty members and companions on the same itinerary; the member must be active at booking and travel. Book by 1 Jan 2027 for travel any time. Minimum 2-night hotel; at least one Delta flight; not Globus brands, Asia escorted tours or groups of 10+. Submit a military email on the page to get an eCertificate code. Military pet travel (pets checked on PCS orders, $200). Discounted medical-emergency fares for families of war-injured members. No lounge or change-fee perk is stated.",
    "stacking": "Not stated.",
    "how_to_book": "Active duty only: call Delta Reservations at 800-221-1212 and ask for the active-duty military fare for personal travel. Compare it with the public fare on delta.com. Bring your military ID to the counter for the leisure bag allowance. Veterans: no Delta-specific benefit, so book public fares.",
    "booking_url": "https://www.delta.com/us/en/special-circumstances/military-travel/overview",
    "sources": [
      "https://www.delta.com/us/en/special-circumstances/military-travel/overview",
      "https://www.delta.com/us/en/baggage/checked-baggage/military-baggage-allowance",
      "https://www.delta.com/content/www/en_US/traveling-with-us/special-travel-needs/military-flights.html",
      "https://www.military.com/discounts/delta-air-lines-military-discount",
      "https://pro.delta.com/content/agency/us/en/policy-library/special-fare-programs/military-government.html",
      "https://www.deltavacations.com/military"
    ],
    "confidence": "medium",
    "last_verified": "2026-11-28",
    "quick": {
      "active_duty_fare": "Unpublished % (phone)",
      "veteran_fare": "Nothing",
      "veteran_free_bags": "No",
      "active_duty_bags_personal": "2 free (3 in premium)",
      "status": "operating"
    }
  },
  {
    "airline": "United Airlines",
    "iata": "UA",
    "military_fares": "yes",
    "military_fare_details": "The Active-Duty Military Leisure Discount is 5% off the published base fare on select United/United Express-operated flights bought on united.com or in the app. You verify once in MileagePlus, then on the booking form under 'Choose your program' select 'Military Discount'. Eligible flights are marked with a discount indicator. Rules: the trip must start in the US, Guam, PR, USVI or Canada. The active-duty account holder must be on the itinerary, with up to 9 passengers (dependents on the same record). Basic Economy and promotional fares are excluded, it can't be combined with other discounts, and taxes and surcharges aren't discounted. [All from united.com]",
    "eligible": [
      "active_duty",
      "reserve",
      "national_guard",
      "dependents"
    ],
    "veterans_note": "No flight discount and no bag perk. Bag and boarding benefits cover active duty, Reserve/Guard only on active orders, and people discharged within 7 days of travel. The 5% leisure discount is active duty only, and Reserve/Guard aren't on the verification form. The only veteran item is a United Vacations flight+hotel package discount for 'active duty and veteran' personnel. A WeSalute 5%-off-United offer link that third-party sites cite now redirects to a generic WeSalute Travel page, so treat it as discontinued.",
    "verification": "Online: MileagePlus > My Account > Military Discount. Status is checked by ID Dataweb, a third party. If asked, upload an LES from the last 90 days or orders issued within the past year, with the name matching your MileagePlus profile. You re-verify every year. For bags: military ID at the airport (standard practice; the bag page doesn't name the document).",
    "bags_leisure": "Personal travel: 3 free bags in all cabins, 62 in, 70 lb each. Dependents get the same if they're on the same reservation. A dependent travelling alone without orders gets the normal allowance. United/United Express flights only, not Star Alliance partner segments. [united.com checked-bags page]",
    "bags_orders": "On military orders: 5 free bags, 115 in, 100 lb each. A dependent travelling on travel orders gets 2 free bags at 62 in / 70 lb. Dependents may travel alone when the trip is due to orders.",
    "other_perks": "Pre-boarding for active military. United Club access 'if there's space available and you meet the access requirements' (wording vague). Military pet program on HNL-GUM with current orders. United Vacations military discount.",
    "stacking": "Can't be combined with other discounts (united.com; not re-checked on 26 Nov).",
    "how_to_book": "Active duty only: (1) Sign in to MileagePlus and complete Military Discount verification (have an LES or orders ready). (2) On united.com or in the app, select 'Military Discount' under 'Choose your program'. (3) Pick a flight tagged with the discount, not Basic Economy. (4) Show military ID at check-in for 3 free bags. Veterans: no United perk.",
    "booking_url": "https://www.united.com/en/us/fly/company/company-info/military-benefits-and-discounts.html",
    "sources": [
      "https://www.united.com/en/us/fly/company/company-info/military-benefits-and-discounts.html",
      "https://www.united.com/en/us/fly/company/company-info/military-verification.html",
      "https://www.united.com/en/us/fly/baggage/checked-bags.html#militarycheckedbagpolicy",
      "https://www.wesalute.com/offer/18931-united?g=military"
    ],
    "confidence": "medium",
    "last_verified": "2026-11-25",
    "quick": {
      "active_duty_fare": "5% online (verify once)",
      "veteran_fare": "Nothing",
      "veteran_free_bags": "No",
      "active_duty_bags_personal": "3 free",
      "status": "operating"
    }
  },
  {
    "airline": "American Airlines",
    "iata": "AA",
    "military_fares": "unclear",
    "military_fare_details": "aa.com only says 'We offer government or military fares in some markets. Call Reservations for more information.' It publishes no discount amount, online search option or eligibility rules.",
    "eligible": [
      "active_duty",
      "dependents"
    ],
    "veterans_note": "No flight discount and no bag perk. Veterans, active duty and families who pay for WeSalute+ get 10% off the land portion (hotel, car and so on) of American Airlines Vacations packages that start in the 50 states. That's not airfare. [aa.com links to WeSalute; terms read on wesalute.com]",
    "verification": "Military ID at the check-in counter, plus orders for the orders allowance. Dependents on orders show a Military Dependent ID and a copy of the active orders. Boarding perk needs military ID. [aa.com]",
    "bags_leisure": "Active U.S. military on personal or leisure travel: up to 3 free bags, 50 lb and 62 in each. Only on American-marketed and American-operated itineraries, not partner-operated codeshares. 'Active' means Air Force, Army, Coast Guard, Marines, Navy, Space Force and cadets. Explicitly excluded: Reserves, National Guard, civilian military ID holders and USPHS. The rules give dependents no leisure bag perk.",
    "bags_orders": "Up to 5 free bags, 100 lb and 115 in each (126 in before 17 Apr 2024). Dependents on orders get the same with a dependent ID and a copy of the orders. (aa.com's specialty-items page says up to 3 on orders; the benefits page says 5. We show 5.)",
    "other_perks": "Active-duty military with ID board in Group 1 alongside First. Pet charges waived for working military dogs on duty. Checked pets accepted for active duty on assignment. Miles for Heroes donations. Preferred seats are free for active military traveling on a military fare. Military-fare tickets can't prepay bags online. Free Admirals Club entry for U.S. military personnel traveling in uniform on a same-day American-operated flight: show military ID and the boarding pass. You can bring immediate family (spouse, domestic partner and/or children under 18) or up to 2 guests. Subject to lounge capacity; not at the Airspace Lounge in San Diego or the JAL Sakura Lounge in Honolulu. No stated change-fee perk. (The Admirals Club rule is from aa.com's club page; the other perks are from aa.com search snippets, as those pages returned 403.)",
    "stacking": "Airfare: not stated. The WeSalute+ 10% off AA Vacations land portions combines with AA Vacations promotions.",
    "how_to_book": "Book public fares on aa.com, or call AA Reservations to ask whether a military fare exists on your route. Active duty: show military ID at the counter for 3 free bags and at the gate for Group 1. Book only flights that American markets and operates, or the bag waiver won't apply. Veterans: there's no airfare perk, but WeSalute+ members save 10% on the land portion of round-trip AA Vacations packages, booked online only through WeSalute's private AA Vacations site (going to aavacations.com any other way, or changes made by phone agents, lose the discount).",
    "booking_url": "https://www.aa.com/web/i18n/customer-service/programs-products/military-benefits.html",
    "sources": [
      "https://www.aa.com/web/i18n/customer-service/programs-products/military-benefits.html",
      "https://www.aa.com/web/i18n/travel-info/baggage/specialty-and-sports.html#militarybags",
      "https://www.wesalute.com/offer/20281-american-airlines?g=military",
      "https://www.aa.com/web/i18n/customer-service/contact-american/reservations-and-ticket-changes.html",
      "https://www.aa.com/web/i18n/travel-info/clubs/admirals-club-access.html"
    ],
    "confidence": "high",
    "last_verified": "2026-11-28",
    "quick": {
      "active_duty_fare": "Some markets (phone)",
      "veteran_fare": "Nothing on flights",
      "veteran_free_bags": "No",
      "active_duty_bags_personal": "3 free",
      "status": "operating"
    }
  },
  {
    "airline": "Alaska Airlines",
    "iata": "AS",
    "military_fares": "yes",
    "military_fare_details": "A special military fare 'in some markets', sold by phone only through Alaska or Hawaiian Reservations as a new ticket with instant ticketing. Normal fare rules and change fees apply. It's valid on Alaska, Hawaiian, Horizon and SkyWest-for-Alaska flights. No discount percentage is published. It doesn't apply to TDY travel or to retirees. Separately, WeSalute+ members, including veterans, get 5% off base fares for up to 6 people, year-round, no blackouts, booked only through WeSalute's 'Atmos for Business' portal. You must link an Atmos Rewards account. Not valid on Saver fares or select First Class fares. Not valid on codeshares, and it can't be combined with other promotions or award travel. (WeSalute's offer page also says it works on sale prices, so the page contradicts itself; treat Saver as excluded.) [Fare rules: alaskaair.com. WeSalute terms: wesalute.com, linked from Alaska's benefits page]",
    "eligible": [
      "active_duty",
      "reserve",
      "dependents",
      "veterans"
    ],
    "veterans_note": "The phone military fare covers only people discharged within 7 days, who must finish travel within 7 days of discharge. It does not cover veterans in general or retirees. Veterans' real option is the paid WeSalute+ membership, which gives 5% off base fares through its 'Atmos for Business' portal with a linked Atmos Rewards account (not Saver fares, select First Class or codeshares). WeSalute+ costs $9.99 month-to-month, or $59.95/yr (+$4.95 processing fee) (wesalute.com). No veteran bag perk: retirees get free bags only on orders. Also Honor Flight reduced fares.",
    "verification": "Military fare: show a valid active-duty Armed Forces ID, or separation papers within 7 days of discharge. Dependents aged 10 and over show a Uniformed Services dependent ID marked 'active' at check-in. Bags and lounge: valid military ID. Veterans: WeSalute+ membership, checked by WeSalute.",
    "bags_leisure": "The pages conflict. The Alaska/Hawaiian baggage-waiver table says active duty with ID on leisure travel (no orders) gets bags 1-3 free at 70 lb and 'free up to 5 at 70 lbs., then determined by region'. Dependents without orders on the same reservation get 2 free at 50 lb (footnote: from bookings made after 14 Oct 2025; before that, dependents matched active duty). The 'Military and veteran benefits' page still says 'first 2 bags free; 5 on orders'. Treat the bag table as current (likely 5 free) and confirm.",
    "bags_orders": "Active duty and dependents on orders: up to 5 free at 70 lb, with overweight and oversize fees waived for up to 5 bags. U.S. military retirees on orders: free bags as well.",
    "other_perks": "Gate agents offer early boarding. Free change or cancel-and-refund when military orders prevent travel. Discounted Alaska Lounge day pass for active-duty members with military ID on paid or award Alaska tickets (price not published); free on official travel booked through SATO departing within 3 hours, space available. 15% off food bought on board for active-duty members and their accompanying spouse and dependent children: show military ID to the flight attendant. Pet-cargo discount on PCS.",
    "stacking": "Military bag waivers don't combine with other free-bag allowances. The WeSalute+ 5% can't be combined with other promotions or award travel.",
    "how_to_book": "Active duty or Reserve on active duty: call Alaska Reservations, ask for the military fare on your route, and compare it with alaskaair.com. Veterans and everyone else: join WeSalute+, link your Atmos Rewards account, and book through WeSalute's 'Atmos for Business' portal for 5% off base fares (not Saver fares or select First Class). Bring military ID for bags, early boarding and the lounge-pass discount.",
    "booking_url": "https://www.alaskaair.com/content/planning/military-fares",
    "sources": [
      "https://www.alaskaair.com/content/planning/military-fares",
      "https://www.alaskaair.com/content/about-us/social-responsibility/salute-to-service",
      "https://www.alaskaair.com/content/travel-info/baggage/baggage-fee-waivers-exceptions",
      "https://www.wesalute.com/get-alaska-airlines",
      "https://www.wesalute.com/offer/19396-alaska-airlines?g=military",
      "https://www.alaskaair.com/content/about-us/help-contact/contact-us"
    ],
    "confidence": "medium",
    "last_verified": "2026-11-28",
    "quick": {
      "active_duty_fare": "Some markets (phone)",
      "veteran_fare": "5% with WeSalute+",
      "veteran_free_bags": "No",
      "active_duty_bags_personal": "2–5 free (pages conflict)",
      "status": "operating"
    }
  },
  {
    "airline": "Hawaiian Airlines (Alaska Air Group)",
    "iata": "HA",
    "military_fares": "yes",
    "military_fare_details": "Same programme as Alaska. hawaiianairlines.com now serves the identical shared 'Military fares' page ('At Alaska Airlines and Hawaiian Airlines...'): phone-only military fare in some markets through Alaska or Hawaiian Reservations, valid on Hawaiian-operated flights. WeSalute+ 5% off covers Hawaiian fares too, on Alaska's terms: base fares only, through the 'Atmos for Business' portal with a linked Atmos Rewards account, not Saver fares, select First Class or codeshares, and not with other promotions (WeSalute's T&C names only Alaska, Horizon and SkyWest flights; its body text says Hawaiian too). How the merger changed things [alaskaair news releases]: single FAA operating certificate on 29 Oct 2025, then a shared Sabre reservation system on 22 Apr 2026. Hawaiian flights are now sold under the AS code ('operated by Alaska as Hawaiian Airlines'), loyalty is Atmos Rewards, and the military fare, bag-waiver and veteran-benefit pages are one shared Alaska/Hawaiian policy. The Hawaiian brand and website stay, but the content is Alaska's. The old Hawaiian military URL I tried (/our-services/special-services/military) now 404s. Third-party 'Hawaiian military baggage' pages describe the old, separate policy and are stale.",
    "eligible": [
      "active_duty",
      "reserve",
      "dependents",
      "veterans"
    ],
    "veterans_note": "Same as Alaska. Veterans get no fare or bag perk directly, except people discharged within 7 days on the military fare. They get 5% off base fares through paid WeSalute+ (Atmos Rewards account linked; not Saver fares or select First Class). WeSalute+ costs $9.99 month-to-month, or $59.95/yr (+$4.95 processing fee) (wesalute.com). Hawaiian flights are sold under the AS code, so search them as AS.",
    "verification": "Same as Alaska: active-duty Armed Forces ID or separation papers within 7 days. Dependents aged 10 and over need a dependent ID marked active. Military ID for bags. WeSalute+ membership for the veteran discount.",
    "bags_leisure": "The shared Alaska/Hawaiian waiver table, served on hawaiianairlines.com too: active duty with ID on leisure, free up to 5 bags at 70 lb. Dependents without orders on the same reservation, 2 free at 50 lb. The shared benefits page still says 2 free, so confirm.",
    "bags_orders": "Up to 5 free at 70 lb, with overweight and oversize waived up to 5 bags. Dependents on orders the same. Retirees on orders get free bags.",
    "other_perks": "Same as Alaska: early boarding, free change or refund when orders interfere, discounted lounge day pass with military ID (free on SATO official travel), 15% off inflight food. Hawaiian joined oneworld in spring 2026 per Alaska's release; that has no military effect.",
    "stacking": "Military bag waivers don't combine with other free-bag allowances. The WeSalute+ 5% can't be combined with other promotions or award travel.",
    "how_to_book": "Same as Alaska. Call Reservations for the military fare (active duty), or use WeSalute+'s 'Atmos for Business' portal with a linked Atmos Rewards account for 5% off base fares (veterans; not Saver fares). Show military ID at check-in.",
    "booking_url": "https://www.hawaiianairlines.com/content/planning/military-fares",
    "sources": [
      "https://www.hawaiianairlines.com/content/planning/military-fares",
      "https://www.hawaiianairlines.com/content/about-us/social-responsibility/salute-to-service",
      "https://www.hawaiianairlines.com/content/travel-info/baggage/baggage-fee-waivers-exceptions",
      "https://news.alaskaair.com/company/alaska-airlines-and-hawaiian-airlines-reach-major-integration-milestone-a-single-operating-certificate/",
      "https://news.alaskaair.com/alaska-airlines/a-technical-milestone-for-the-alaska-and-hawaiian-combination-and-what-it-means-for-your-travel/",
      "https://www.wesalute.com/get-alaska-airlines",
      "https://www.wesalute.com/offer/19396-alaska-airlines?g=military"
    ],
    "confidence": "medium",
    "last_verified": "2026-11-26",
    "quick": {
      "active_duty_fare": "Some markets (phone)",
      "veteran_fare": "5% with WeSalute+",
      "veteran_free_bags": "No",
      "active_duty_bags_personal": "Same as Alaska",
      "status": "operating"
    }
  },
  {
    "airline": "JetBlue Airways",
    "iata": "B6",
    "military_fares": "yes",
    "military_fare_details": "5% off the base fare on JetBlue-operated flights for active duty and dependents on the same reservation, for leisure or duty travel. Book by contacting JetBlue (chat or phone); it isn't an online search option. JetBlue's travel-agent page explains how it works. The fare basis contains MIL01. There's no advance-purchase rule and all fares are eligible, but the discount is tied to a single fare bucket (M, R or V) with no last-seat availability, so it can vanish on busy flights. You give the member's name, branch and rank. Excluded: JetBlue Vacations, TrueBlue awards, partner flights, and fees and taxes. [jetblue.com]",
    "eligible": [
      "active_duty",
      "dependents",
      "veterans",
      "retirees"
    ],
    "veterans_note": "Retirees, veterans and families who pay for WeSalute+ (formerly Veterans Advantage) get 5% off the base fare plus 2 free checked bags at 50 lb on JetBlue-operated flights. At least one traveller on the reservation must be a member at booking. Book only through JetBlue chat or phone with your WeSalute+ (VetRewards) Member ID. Not online, and not at the airport. JetBlue waives its $25 phone reservation fee for WeSalute+ members. Ask for your 2 free bags when you make the phone reservation. The ticket designator is VETS. WeSalute+ costs $9.99 month-to-month, or $59.95/yr (+$4.95 processing fee) (wesalute.com). [jetblue.com; wesalute.com]",
    "verification": "Active duty: a valid DoD Common Access Card, plus travel orders for duty travel. Dependents travelling separately on duty trips show a Military Dependent ID. Veterans and retirees: WeSalute+ Member ID given to JetBlue support at booking.",
    "bags_leisure": "Active duty on leisure: 2 free checked bags at 50 lb, with dependents on the same reservation getting the same. WeSalute+ veterans and retirees: 2 free at 50 lb. JetBlue-operated only; partner-marketed or partner-operated segments are excepted.",
    "bags_orders": "Duty travel: up to 5 free bags at 99 lb each for the member and dependents on the same itinerary. Immediate family may be on a separate reservation if they show a dependent ID. Travel orders and CAC required.",
    "other_perks": "The 5% discount also applies on duty travel. JetBlue's page names no boarding, lounge or change-fee perk. GSA/DG government fares (refundable) are for official travel paid with a government card only.",
    "stacking": "The WeSalute+ 5% and the 2 free bags come together, and you still earn TrueBlue points. The MIL fare works on all fares but not with JetBlue Vacations, TrueBlue awards or partner flights; with JetBlue sales: not stated.",
    "how_to_book": "Active duty: find the flight on jetblue.com, then use 'Chat with Us' or call 1-800-JETBLUE and ask for the military discount (MIL fare). Have your name, branch and rank ready, and bring your CAC to the airport. Veterans and retirees: join WeSalute+, then chat with or call JetBlue with your Member ID to book with 5% off and 2 free bags. Ask for the 2 bags while you book; there's no $25 phone fee for members.",
    "booking_url": "https://www.jetblue.com/flying-with-us/military-customers",
    "sources": [
      "https://www.jetblue.com/flying-with-us/military-customers",
      "https://www.jetblue.com/travel-agents/government-fares",
      "https://www.wesalute.com/offer/18576-jetblue?g=military"
    ],
    "confidence": "high",
    "last_verified": "2026-11-26",
    "quick": {
      "active_duty_fare": "5% (chat/phone)",
      "veteran_fare": "5% + 2 free bags with WeSalute+",
      "veteran_free_bags": "Yes, with WeSalute+",
      "active_duty_bags_personal": "2 free",
      "status": "operating"
    }
  },
  {
    "airline": "Southwest Airlines",
    "iata": "WN",
    "military_fares": "yes",
    "military_fare_details": "Southwest has 'military fares', but they are not sold on Southwest.com. You book them by calling 1-800-I-FLY-SWA (1-800-435-9792) or at a ticket counter, and Rapid Rewards points can't be used for them. Southwest does not publish a percentage off, so compare the military fare with the public web fare (my advice, not a Southwest statement). Who qualifies: active duty; reservists, National Guard and Coast Guard members only 'with active orders'; cadets and midshipmen at the four service academies; and authorized dependents. Government fares (GVT/GST/YCA) are separate and are for official travel only. [Source: Southwest's own pages]",
    "eligible": [
      "active_duty",
      "reserve",
      "national_guard",
      "dependents"
    ],
    "veterans_note": "Nothing. Southwest's military page names veterans only for hiring, Honor Flight and Wounded Warrior partnerships. Veterans and retirees aren't eligible for military fares, the bag-fee exemption or early boarding.",
    "verification": "Show a valid Uniformed Services Active Duty ID card at the ticket counter or check-in. Dependents 12 and older need a card showing active-duty dependent status. There's no online verification.",
    "bags_leisure": "Active duty with a valid ID: the bag-policy table lists the 1st and 2nd checked bags as free on mainland flights, plus a free carry-on and personal item. The military page also exempts them from the two-piece limit and from excess, oversize and overweight fees, as long as no bag is over 100 lb or 80 linear inches (limit 20 pieces per flight; 'No fee is charged for additional pieces of baggage', military page, rechecked 29 Nov 2026). The general bag table lists only the 1st and 2nd as free for active duty and a $150 3rd+ fee with no military note, so carry the military page's wording. Dependents traveling without the member pay normal fees. The exemption applies to personal trips too; it isn't tied to orders. Everyone else pays: $45 first / $55 second on U.S. mainland travel booked on or after Apr 9, 2026 (southwest.com bag policy; $35/$45 if booked before).",
    "bags_orders": "Same as personal travel; Southwest doesn't set a separate allowance for orders or PCS. People on official orders can ship firearms secured in a crate or hard-sided case (arrange it ahead with airport officials).",
    "other_perks": "Active duty with ID can board in Priority Boarding, just before Group 1. Military working-dog handlers need a DoD ID plus DD Form 1610 or PCS orders. A site banner says Rapid Rewards changes take effect Jan 1, 2027; the new 2027 bag tables have no active-duty row, so check again in January.",
    "stacking": "Rapid Rewards points can't be used for military fares. With sales: not stated.",
    "how_to_book": "Active duty or dependent: call 1-800-435-9792, ask for the military fare and compare it with the southwest.com price. Either way, show your active-duty ID at the counter for free bags and Priority Boarding. Veterans: book on southwest.com like any customer; you get no military benefit.",
    "booking_url": "https://www.southwest.com/military-travel/",
    "sources": [
      "https://www.southwest.com/military-travel/",
      "https://support.southwest.com/helpcenter/article/southwest-military-benefits",
      "https://www.southwest.com/bagpolicy/"
    ],
    "confidence": "high",
    "last_verified": "2026-11-29",
    "quick": {
      "active_duty_fare": "Unpublished % (phone)",
      "veteran_fare": "Nothing",
      "veteran_free_bags": "No",
      "active_duty_bags_personal": "Up to 20 free (100 lb each)",
      "status": "operating"
    }
  },
  {
    "airline": "Spirit Airlines",
    "iata": "NK",
    "military_fares": "no",
    "military_fare_details": "SPIRIT NO LONGER FLIES. It shut down on Sat May 2, 2026, after a federal rescue deal fell through, and is being wound down in its second Chapter 11 case (25-11897, S.D.N.Y.). On 25 Nov 2026, spirit.com and customersupport.spirit.com don't even resolve in DNS. Before the shutdown Spirit had no military fares. [Shutdown: CBS News and other search results; DNS: my own lookup]",
    "eligible": [],
    "veterans_note": "Nothing; the airline isn't operating. Before the shutdown, its bag perk covered active duty only, never veterans.",
    "verification": "Not applicable. Before the shutdown it used ID.me on spirit.com (third-party reports; Spirit's own page can't be reached).",
    "bags_leisure": "Not applicable. Before the shutdown, active duty plus spouse and children got 2 free checked bags and a carry-on (third-party reports).",
    "bags_orders": "Not applicable.",
    "other_perks": "None. Old Spirit tickets and credits are being handled in the bankruptcy: card purchases made directly with Spirit get automatic refunds; travel-agency bookings go back to the agency; credits, vouchers and points are being decided by the court.",
    "stacking": "Not applicable.",
    "how_to_book": "You can't. Take Spirit off any MilitaryVoices.io travel guide or comparison.",
    "booking_url": "",
    "sources": [
      "https://www.cbsnews.com/amp/news/spirit-airlines-shutting-down-failed-rescue-deal/"
    ],
    "confidence": "high",
    "last_verified": "2026-11-25",
    "quick": {
      "active_duty_fare": "—",
      "veteran_fare": "—",
      "veteran_free_bags": "—",
      "active_duty_bags_personal": "—",
      "status": "stopped flying 2 May 2026"
    }
  },
  {
    "airline": "Frontier Airlines",
    "iata": "F9",
    "military_fares": "no",
    "military_fare_details": "Frontier's own FAQ says Frontier 'does not offer military discounts'. It offers bag waivers only. [Source: Frontier FAQ]",
    "eligible": [
      "active_duty",
      "reserve",
      "national_guard",
      "dependents"
    ],
    "veterans_note": "Nothing. Both Frontier pages cover only current service members ('serving or may be called to serve'). Veterans and retirees aren't mentioned and pay standard fees. Eligible also includes cadets of the five service academies (incl. Merchant Marine), USPHS Commissioned and Ready Reserve Corps, and NOAA Commissioned Officers.",
    "verification": "The newer bags FAQ (last modified 11/09/2026) says to verify with ID.me in the Frontier mobile app ('Sign in with ID.me') at booking, in Manage My Booking or at check-in, and the waiver then applies automatically. The older discounts FAQ (last modified 02/20/2026) says to show a CAC or Reserve Armed Forces ID at check-in or the gate. The two conflict, so do the ID.me step and also carry your CAC. Only one eligible adult on the reservation needs to verify with ID.me.",
    "bags_leisure": "Eligible service members get 1 personal item, 1 carry-on and 2 checked bags free, with oversize and overweight fees waived on those two (bags must still be within size and weight limits). A spouse and children on the same itinerary are covered only when the service member is traveling with them. This applies to personal trips; orders aren't required.",
    "bags_orders": "Same as personal travel; Frontier doesn't publish a separate allowance for orders or PCS. A third bag or more costs the standard fee.",
    "other_perks": "Neither Frontier page mentions military early boarding.",
    "stacking": "Not stated.",
    "how_to_book": "Book any fare on flyfrontier.com or in the app. In the Frontier app, choose 'Sign in with ID.me' (at booking, in Manage My Booking or at check-in) and verify as active duty or Guard/Reserve. Carry your CAC to the airport as backup.",
    "booking_url": "https://faq.flyfrontier.com/help/military-personnel-bags",
    "sources": [
      "https://faq.flyfrontier.com/help/military-personnel-bags",
      "https://faq.flyfrontier.com/help/do-you-offer-military-discounts"
    ],
    "confidence": "high",
    "last_verified": "2026-11-28",
    "quick": {
      "active_duty_fare": "None",
      "veteran_fare": "Nothing",
      "veteran_free_bags": "No",
      "active_duty_bags_personal": "2 free + carry-on",
      "status": "operating"
    }
  },
  {
    "airline": "Allegiant Air",
    "iata": "G4",
    "military_fares": "no",
    "military_fare_details": "'Allegiant Honors' has no percentage-off fare. The money benefits: no change or cancellation fees for active-duty or reserve members whose orders change, and a full refund (fees included) if travel is cancelled because of orders. Separately, people visiting a service member injured in the line of duty get the lowest available fare if they travel within 90 days of the injury. [Source: Allegiant's own page]",
    "eligible": [
      "active_duty",
      "reserve",
      "national_guard",
      "veterans",
      "retirees",
      "dependents"
    ],
    "veterans_note": "Allegiant's own page names veterans: 2 free checked bags (under 99 lb each), oversize fees waived up to 115 linear inches, 1 free carry-on, 1 free personal item, 1 in-cabin pet free and priority boarding, on domestic flights, for personal travel. Proof can be a DD-214, a veteran ID card or a driver's license with a veteran mark. The current page doesn't name retirees; Allegiant's 2024 press release says 'retired military veterans' qualify, so retirees are covered as veterans.",
    "verification": "Show military ID at the airport, where an agent checks it and adds the free items. Accepted: CAC, Uniformed Services ID, DD Form 2, DD-214, DD Form 2765, a veteran ID card, or a driver's license with a veteran designation. Spouses: DD Form 1173 or 1173-1, with the sponsor on the same reservation. Children under 10 need no ID. Allegiant describes no online verification.",
    "bags_leisure": "Service members and veterans get up to 2 checked bags (under 99 lb each; the 2024 release says under 100 lb) with oversize fees waived up to 115 linear inches, 1 carry-on, 1 personal item and 1 in-cabin pet, all free. A spouse, partner or children on the same reservation get the same. Domestic flights only.",
    "bags_orders": "Same bags. With orders, active-duty and reserve members also get no change or cancel fees, and a full refund (with documents) if orders cancel the trip; this extends to family on the same reservation.",
    "other_perks": "Priority boarding for eligible travelers, including U.S. military veterans and their spouse, domestic partner, children and dependents on the same itinerary (Customer Service Plan). One in-cabin pet free. If you prepaid bags online, call Customer Care after your ID is checked to get a credit for the eligible fees. Allegiant bought Sun Country on 13 May 2026, but the airlines still run separately: separate brands, booking systems, websites, apps and loyalty programs. Allegiant's military and veteran perks are published for Allegiant flights only, so they don't carry over to Sun Country flights (Allegiant's pages don't say either way).",
    "stacking": "Not stated.",
    "how_to_book": "Book a normal fare on allegiantair.com and don't buy bags or a carry-on. At the airport, go to the counter with your veteran or military ID (DD-214, VA card or a license with a veteran mark works) and the agent adds the free bags, pet and boarding pass. If you already paid for bags, call Customer Care for a credit.",
    "booking_url": "https://www.allegiantair.com/military-discount",
    "sources": [
      "https://www.allegiantair.com/military-discount",
      "https://ir.allegiantair.com/news/news-details/2024/Allegiant-Salutes-our-Military-Members-and-Veterans-with-Benefits-for-Passengers-and-Team-Members/default.aspx",
      "https://www.allegiantair.com/customer-service-plan",
      "https://www.allegiantair.com/together-we-fly"
    ],
    "confidence": "high",
    "last_verified": "2026-11-28",
    "quick": {
      "active_duty_fare": "None (fee waivers on orders)",
      "veteran_fare": "Free bags + priority boarding",
      "veteran_free_bags": "Yes, 2 free with DD-214/VA ID",
      "active_duty_bags_personal": "2 free + carry-on",
      "status": "operating"
    }
  },
  {
    "airline": "Sun Country Airlines",
    "iata": "SY",
    "military_fares": "no",
    "military_fare_details": "None of the suncountry.com pages I read (bags page, help center: bags & seats, flights) offers a military fare or discount. The only published benefit is free bags for active duty. [Source: Sun Country's own pages, read in a browser because the site blocks automated fetching]",
    "eligible": [
      "active_duty"
    ],
    "veterans_note": "Nothing. Sun Country's FAQ says it plainly: 'standard bag fees apply for travel companions and Veterans.' The Contract of Carriage also counts people discharged within 7 days of travel.",
    "verification": "Sun Country's pages don't say how status is checked. Third-party guides (Thrifty Traveler, updated Aug 13, 2026; UpgradedPoints) say you show a valid CAC marked 'Uniformed Services' at the airport.",
    "bags_leisure": "Active U.S. military get 2 checked bags up to 100 lb each, 1 overhead carry-on and oversize fees waived on the first two checked bags. Companions and dependents pay standard fees. The page doesn't limit this to orders, so it covers personal trips.",
    "bags_orders": "Same as personal travel; Sun Country publishes no separate allowance for orders or PCS. A third bag or more costs the standard fee. For four or more bags, call Reservations.",
    "other_perks": "A Sun Country 'stories' blog post says military members can board early on scheduled flights, but the help center doesn't confirm it. Sun Country also flies military charters (a separate business, not open to the public). Owned by Allegiant since 13 May 2026, but still sold and run separately: book and manage on suncountry.com, separate loyalty, and Sun Country's own bag rules apply (Allegiant's veteran perks don't). Second-hand (AirlineGeeks, July 2026): the Sun Country brand goes once the FAA issues a single certificate, estimated 18-24 months out. Recheck then.",
    "stacking": "Not stated.",
    "how_to_book": "Book any fare on suncountry.com without adding bags. At the airport, check in at the counter with your CAC and ask for the active-military bag waiver.",
    "booking_url": "https://www.suncountry.com/help-center/bags-and-seats",
    "sources": [
      "https://www.suncountry.com/help-center/bags-and-seats",
      "https://www.suncountry.com/bags-optional-services",
      "https://www.suncountry.com/help-center/flights",
      "https://thriftytraveler.com/guides/airlines/sun-country-baggage-fees/",
      "https://stories.suncountry.com/post/honoring-veterans-lisa-krieg-s-journey-from-the-u-s-air-force-to-director-of-business-intelligence",
      "https://ir.suncountry.com/static-files/0e75bae8-3e47-4c35-8e63-9f78cf003b6b",
      "https://www.allegiantair.com/together-we-fly",
      "https://ir.allegiantair.com/news/news-details/2026/Allegiant-Completes-Acquisition-of-Sun-Country-Airlines-Creating-the-Leading-Leisure-Focused-U-S--Airline/default.aspx"
    ],
    "confidence": "high",
    "last_verified": "2026-11-28",
    "quick": {
      "active_duty_fare": "None",
      "veteran_fare": "Nothing",
      "veteran_free_bags": "No",
      "active_duty_bags_personal": "2 free",
      "status": "operating"
    }
  },
  {
    "airline": "Breeze Airways",
    "iata": "MX",
    "military_fares": "yes",
    "military_fare_details": "15% off base fares with a free WeSalute membership. The current WeSalute offer page says: round-trip bookings only, on flybreeze.com or the Breeze app, at least 7 days before travel, entering your unique WeSalute code at booking (it can't be added afterwards). It applies to No Flex fares and the Nice/Nicer/Nicest bundles and still earns BreezePoints. Book by Dec 4, 2026 for travel through Feb 10, 2027. Breeze's own site doesn't show this offer (flybreeze.com/wesalute returns 404), so all of this comes from WeSalute's offer page, the May 27, 2025 joint press release and UpgradedPoints (updated Jun 8, 2026).",
    "eligible": [
      "active_duty",
      "reserve",
      "national_guard",
      "veterans",
      "dependents"
    ],
    "veterans_note": "Veterans (and their immediate family) get the 15% WeSalute fare discount: free WeSalute membership, round-trip, 7+ days ahead, booking deadline Dec 4, 2026. Veterans with a valid military ID also get pre-boarding and 20% off onboard food and drinks (Breeze Military Policies). Apart from pre-boarding, those perks don't extend to spouses or dependents. They get NO free bags: Breeze's own Military Bag Allowance page says 'Regular bag charges will apply for all veterans, retired U.S. military members, ROTC, and spouses and families of active-duty members.'",
    "verification": "Discount: WeSalute verifies your status and gives you a code. Bags: check in at the ticket counter with a valid U.S. military ID, and show it again at the gate for the free carry-on and preboarding. [Breeze's own page]",
    "bags_leisure": "Active-duty U.S. military only: 1 carry-on and 2 checked bags free, checked bags up to 99 lb and 80 linear inches with no oversize or overweight charges. Don't add bags at booking; the counter handles it. [Breeze's own page]",
    "bags_orders": "Active duty traveling on orders: 1 carry-on and up to 5 checked bags free, same 99 lb / 80 in limits. [Breeze's own page]",
    "other_perks": "Veterans and active duty showing a valid military ID get pre-boarding. Veterans also get 20% off onboard food and drinks (Breeze Military Policies page, read as a search snippet; the page itself returned 403).",
    "stacking": "Applied at booking only, never afterwards. Works on No Flex fares and the Nice/Nicer/Nicest bundles. With Breeze sales: not stated.",
    "how_to_book": "1) Join WeSalute free at wesalute.com and verify your service. 2) Get your Breeze code from the WeSalute Breeze offer. 3) On flybreeze.com or the app, book a round trip at least 7 days out and enter the code before paying. Do this by Dec 4, 2026. 4) Active duty: skip adding bags, check in at the counter with your military ID and show it again at the gate.",
    "booking_url": "https://www.flybreeze.com/support?a=Military-Bag-Allowance---id--kMKKWo06TV-v1duTa_UAdg",
    "sources": [
      "https://www.flybreeze.com/support?a=Military-Bag-Allowance---id--kMKKWo06TV-v1duTa_UAdg",
      "https://www.flybreeze.com/support?a=Baggage-Prices-and-Dimensions---id--EvTT15-VRZWup0Ivwy_VhA",
      "https://www.wesalute.com/offer/51846-breeze-airways?g=military",
      "https://www.wesalute.com/about/press-release-archive/breeze-airways-wesalute-announce-exclusive-partnership-delivering-15",
      "https://www.wesalute.com/brands/breeze-airways",
      "https://upgradedpoints.com/news/breeze-airways-military-discount/",
      "https://www.flybreeze.com/support?a=Military-Policies---id--epqM07_CTn6H7pcuwwuhvQ"
    ],
    "confidence": "medium",
    "last_verified": "2026-11-26",
    "quick": {
      "active_duty_fare": "15% with free WeSalute (book by 4 Dec 2026)",
      "veteran_fare": "15% with free WeSalute (book by 4 Dec 2026)",
      "veteran_free_bags": "No",
      "active_duty_bags_personal": "2 free (5 on orders)",
      "status": "operating"
    }
  },
  {
    "airline": "Avelo Airlines",
    "iata": "XP",
    "military_fares": "yes",
    "military_fare_details": "Avelo's own WeSalute page lists 15% off with WeSalute and 30% off with WeSalute+. The WeSalute offer page adds: basic fares only (not taxes or some carrier fees), one-way or round-trip, new bookings only, no promo code (you start the search from WeSalute's member link and the price is built in), not combinable with other promotions (but WeSalute says the 15%/30% does stack on Avelo PLUS member fares), must be purchased online at aveloair.com, savings lost if you cancel, seats limited, and travel by 12/31/2027. Blackout dates on the 15% tier: 12/23/26, 12/26/26, 1/2/27, 2/13/27, 2/20/27, 5/28–5/31/27, 7/2–7/5/27, 9/3–9/6/27, 11/24/27, 11/28/27 and 12/23–12/26/27. WeSalute says the 30% tier has no blackout dates (travel by 12/31/27). WeSalute+ costs $9.99 month-to-month, or $59.95/yr (+$4.95 processing fee) (wesalute.com).",
    "eligible": [
      "active_duty",
      "reserve",
      "national_guard",
      "veterans",
      "retirees",
      "dependents"
    ],
    "veterans_note": "Veterans and retirees get the WeSalute fare discount (15% with free WeSalute, 30% with WeSalute+). They get NO free bags or priority boarding; Avelo limits those to active duty. Avelo's page doesn't mention family for the discount; WeSalute says WeSalute+ covers immediate family.",
    "verification": "Discount: WeSalute checks your status. Bags and boarding: show a current active-duty military ID and the documents to an Avelo customer support crewmember (at the airport).",
    "bags_leisure": "Active duty on official OR personal travel: 1 carry-on and up to 2 checked bags free (max 70 lb each), with no excess, oversize or overweight charges. On flights with a one-checked-bag limit, it's 1 checked bag plus the carry-on, and embargoes may apply on some flights. [Avelo's own pages]",
    "bags_orders": "Same as personal travel; Avelo explicitly covers 'official or personal travel' with one allowance.",
    "other_perks": "Priority boarding for active duty.",
    "stacking": "Stacks with Avelo PLUS member fares; no other promotions. Savings are lost if you cancel.",
    "how_to_book": "1) Join WeSalute (free for 15%, WeSalute+ for 30% and no blackouts) and verify. 2) Open Avelo's offer in WeSalute and start your flight search from its member link (no code to type); you must buy online at aveloair.com. 3) Avoid blackout dates on the 15% tier. 4) Active duty: show your ID at the airport for free bags and priority boarding.",
    "booking_url": "https://www.aveloair.com/wesalute",
    "sources": [
      "https://www.aveloair.com/wesalute",
      "https://www.aveloair.com/?p=3899",
      "https://www.aveloair.com/optional-services",
      "https://www.wesalute.com/offer/53726-avelo-airlines",
      "https://upgradedpoints.com/news/breeze-airways-military-discount/",
      "https://www.wesalute.com/offer/53731-avelo-airlines?g=military"
    ],
    "confidence": "high",
    "last_verified": "2026-11-26",
    "quick": {
      "active_duty_fare": "15% free WeSalute / 30% WeSalute+",
      "veteran_fare": "15% / 30% with WeSalute",
      "veteran_free_bags": "No",
      "active_duty_bags_personal": "2 free + carry-on",
      "status": "operating"
    }
  },
  {
    "airline": "Cape Air",
    "iata": "9K",
    "military_fares": "no",
    "military_fare_details": "Cape Air's baggage page offers no military fare or discount. The only military benefit is the bag-fee exemption. [Source: capeair.com]",
    "eligible": [
      "active_duty",
      "reserve",
      "national_guard",
      "dependents",
      "retirees"
    ],
    "veterans_note": "Veterans who aren't retirees aren't covered: the current page names only Active Duty, Reserve and National Guard personnel, including dependents and retirees. (An older Cape Air page, and UpgradedPoints, mention a 'Veteran's ID Card' for retired personnel, but the current page doesn't.)",
    "verification": "Show a Military or Dependent ID. The page doesn't say where, so expect to show it at check-in.",
    "bags_leisure": "Standard bag fees are waived for eligible military, dependents and retirees with ID; size and weight limits still apply (50 lb / 62 in standard; 51-70 lb accepted for an extra fee, space permitting; nothing over 70 lb or 62 in). Normal fees for comparison: $30/$40 for tickets issued by 11 Aug 2026; from 12 Aug 2026 they vary by route ($30/$40 to $40/$50). The exemption applies only when the first flight on the ticket is a Cape Air (9K) flight; if a partner airline's flight is first, that airline's military rules apply.",
    "bags_orders": "Same as personal travel; Cape Air publishes no separate allowance for orders.",
    "other_perks": "None stated.",
    "stacking": "Not stated.",
    "how_to_book": "Book on capeair.com (or with a partner airline). If the first flight is Cape Air (9K), skip the bag fees and show your military or dependent ID at check-in for the exemption. If a partner's flight is first, that partner's military bag rules apply instead.",
    "booking_url": "https://www.capeair.com/baggage/",
    "sources": [
      "https://www.capeair.com/baggage/",
      "https://upgradedpoints.com/travel/airlines/cape-air-baggage-fees-policy/"
    ],
    "confidence": "high",
    "last_verified": "2026-11-28",
    "quick": {
      "active_duty_fare": "None",
      "veteran_fare": "Nothing",
      "veteran_free_bags": "Retirees only",
      "active_duty_bags_personal": "Standard bag fees waived",
      "status": "operating"
    }
  },
  {
    "airline": "Air Canada",
    "iata": "AC",
    "military_fares": "no",
    "military_fare_details": "Air Canada publishes no military fare or discount; its military benefit is an enhanced bag allowance. (A third-party guide, The Military Wallet, also says no fare discount is advertised.) [Source: aircanada.com checked-baggage page]",
    "eligible": [
      "active_duty",
      "reserve",
      "retirees"
    ],
    "veterans_note": "Retired U.S. military members qualify for the bag allowance; the page says 'active, retired and reserve members of the Canadian and U.S. military'. Veterans who aren't retirees aren't named. Air Canada doesn't list which U.S. IDs it accepts from retirees (its older policy PDF lists only Canadian documents), so ask before relying on it.",
    "verification": "Valid military identification, shown to an Air Canada agent at the airport. The online and app check-in won't apply it automatically.",
    "bags_leisure": "Up to 3 checked bags at 32 kg (70 lb) each, free, for personal and duty travel. Only on itineraries fully operated by Air Canada, Air Canada Rouge or Air Canada Express; with any other airline in the itinerary, Star Alliance partners included, standard fees apply. Spouses, family members, companions and RCMP officers are not covered.",
    "bags_orders": "Same allowance (3 bags at 70 lb); the page covers duty travel too.",
    "other_perks": "None stated.",
    "stacking": "Not stated.",
    "how_to_book": "Book any fare on aircanada.com, all flights operated by Air Canada, Rouge or Express. When checking in online or in the app, say you're travelling without a checked bag, even if you have one. At the airport, show your military ID to an agent, who tags the bags free. If you already declared a bag, see an agent and they'll waive the fee.",
    "booking_url": "https://www.aircanada.com/us/en/aco/home/plan/baggage/checked.html",
    "sources": [
      "https://www.aircanada.com/us/en/aco/home/plan/baggage/checked.html",
      "https://www.aircanada.ca/content/dam/aircanada/portal/documents/PDF/en/military_baggage_policy.pdf",
      "https://themilitarywallet.com/discounts-on-flights/"
    ],
    "confidence": "high",
    "last_verified": "2026-11-28",
    "quick": {
      "active_duty_fare": "None",
      "veteran_fare": "Nothing",
      "veteran_free_bags": "Retirees only (3 at 70 lb)",
      "active_duty_bags_personal": "3 free (70 lb)",
      "status": "operating"
    }
  },
  {
    "airline": "Lufthansa Group (Lufthansa, Austrian, SWISS, Brussels)",
    "iata": "LH",
    "military_fares": "yes",
    "military_fare_details": "Up to 5% off the published base fare for members of WeSalute (founded as Veterans Advantage; Lufthansa's page still uses the old name). Lufthansa's terms: Lufthansa-operated flights, itineraries must start in the U.S., up to 8 travellers, taxes and carrier surcharges not discounted, some promotional web fares excluded, some routes may be excluded, and eligible flights carry a special offer indicator. WeSalute's page adds Austrian (OS), SWISS (LX) and Brussels Airlines (SN), which Lufthansa's own page doesn't mention. The two pages conflict on where to book: Lufthansa says tickets 'purchased on lufthansa.com', WeSalute says the offer 'is not available on the public reservations site' and is booked through WeSalute's own site (Lufthansa's page also mentions 'a special website'). WeSalute's older Lufthansa offer URL now redirects to a generic marketplace page, so the offer may be winding down. [Sources: lufthansa.com, wesalute.com]",
    "eligible": [
      "active_duty",
      "reserve",
      "national_guard",
      "veterans",
      "retirees",
      "dependents"
    ],
    "veterans_note": "Veterans qualify through WeSalute membership. Lufthansa's page says anyone who served in any branch, in any period, wartime or peacetime, can enroll, plus next of kin (spouse, mother, father, son or daughter). WeSalute's page calls the plan both 'VetRewards' and WeSalute+ and doesn't say whether the free tier is enough. WeSalute+ costs $9.99 month-to-month or $59.95/yr per our existing entries, and its site showed a 3-year promo on 28 Nov.",
    "verification": "WeSalute checks your service when you enroll. Lufthansa itself does no military check.",
    "bags_leisure": "No military bag allowance found on Lufthansa's pages (a third-party blog says there is none). The normal fare allowance applies.",
    "bags_orders": "Not stated.",
    "other_perks": "None stated. Earn Miles & More miles as usual.",
    "stacking": "Can't be combined with other discounts, award tickets (Miles & More or MileagePlus) or travel certificates, and not valid on promotional web fares or retroactively (WeSalute T&C).",
    "how_to_book": "Join WeSalute through the link on Lufthansa's Veterans Advantage page (a 30-day trial is offered), then book through the WeSalute Lufthansa link while signed in. Look for the special offer indicator on eligible U.S.-origin Lufthansa flights and compare with the public fare. Confirm with WeSalute whether Austrian, SWISS and Brussels flights get the discount before relying on it.",
    "booking_url": "https://www.lufthansa.com/us/en/veterans-advantage",
    "sources": [
      "https://www.lufthansa.com/us/en/veterans-advantage",
      "https://www.wesalute.com/get-lufthansa-airlines",
      "https://www.wesalute.com/offers/lufthansa-airlines-honors-you-5-flights",
      "https://www.myticketstoindia.com/blog/lufthansa-baggage-allowance-policy/"
    ],
    "confidence": "low",
    "last_verified": "2026-11-28",
    "quick": {
      "active_duty_fare": "Up to 5% with WeSalute",
      "veteran_fare": "Up to 5% with WeSalute",
      "veteran_free_bags": "No",
      "active_duty_bags_personal": "No",
      "status": "operating"
    }
  },
  {
    "airline": "SATO Travel / Defense Travel System",
    "iata": "",
    "military_fares": "no",
    "military_fare_details": "DTS: NO for personal travel. The Defense Travel Management Office (page now titled 'DoD Booking Systems') says service members, DoD civilians, their dependents and invitational travelers 'may use DTS for local and TDY, or government-funded leave'. It is for official, government-funded travel and you need a CAC/PKI login. GSA City Pair (government) fares can't be used for personal legs. Personal days added to an official trip (DoD calls this 'Leisure in Conjunction with Official Travel', LICWO) go through the trip's official travel agency (the DoD contract travel office); you pay the extra cost yourself, and it stays out of your DTS claim (DTMO guide). SATO: YES, through its leisure arm SatoVacations (CWTSatoTravel), a regular travel agency for 'active duty members, retirees, and military families'. It books flights, packages, cruises and tours by phone at 877-698-2554 (Mon–Fri 8–5 CT), by email or through a trip-request form. It publishes no special military airfare, and veterans aren't named. [Sources: travel.dod.mil, read in a browser; SatoVacations About page]",
    "eligible": [
      "active_duty",
      "retirees",
      "dependents"
    ],
    "veterans_note": "DTS: no access (it's for current service members and DoD civilians on official travel). SatoVacations: veterans who aren't retirees aren't named among its customers, so ask before relying on it. There is no military fare benefit either way.",
    "verification": "DTS: CAC/PKI login plus an account set up by your unit's Defense Travel Administrator. SatoVacations: no eligibility check is described on its pages.",
    "bags_leisure": "Not applicable; the airline's own military policy applies.",
    "bags_orders": "Not applicable. On orders, the airline's own allowance for orders applies (for example, Breeze up to 5 checked bags).",
    "other_perks": "None for personal travel. CWTSatoTravel's 2024 Army OCONUS contract includes standalone leisure travel at some overseas locations only.",
    "stacking": "Not applicable.",
    "how_to_book": "Personal conference trips: don't use DTS. Book directly with the airline using its military or WeSalute route above. If a speaking trip comes with official orders, book the official part in DTS and ask the travel agency to add personal days; you pay the difference. For full-service vacation booking, call SatoVacations at 877-698-2554. SatoVacations can't book Leave in Conjunction with Official Travel, TDY or PCS; use your TMO/DMO for the personal days on an official trip.",
    "booking_url": "https://www.travel.dod.mil/Programs/Defense-Travel-System/",
    "sources": [
      "https://www.travel.dod.mil/Programs/Defense-Travel-System/",
      "https://www.satovacations.com/aboutUs/aboutUs.aspx",
      "https://mycwt.com/news/pr/cwtsatotravel-awarded-five-year-us-army-oconus-contract",
      "https://media.defense.gov/2022/May/11/2002995246/-1/-1/0/DoD_DTS_Best_Practices_Guide_v8.1.PDF",
      "https://travel.dod.mil/programs/dod-travel-systems/defense-travel-system",
      "https://www.satovacations.com/contactUs/contactUs.aspx"
    ],
    "confidence": "medium",
    "last_verified": "2026-11-26",
    "quick": {
      "active_duty_fare": "None for personal trips",
      "veteran_fare": "None",
      "veteran_free_bags": "—",
      "active_duty_bags_personal": "Airline's policy",
      "status": "official travel only"
    }
  }
];

export type TravelerStatus = "veteran" | "active";

/**
 * Airlines whose military fare is only quoted by phone (or chat), for active duty: the ones "Have us call" rings.
 * All six numbers were checked against the airlines' own pages (PM audit, 26 Nov; AA and HA via official-domain
 * snippets). Delta's old Military and Government Desk (800-325-1771) survives only on a retired page, so we ring
 * Reservations. Veterans: JetBlue's WeSalute+ fare is also phone or chat only (see VETERAN_PHONE_ONLY), but it's a
 * fixed 5% off the base fare, so there's nothing to ask by phone and "Have us call" stays active duty only.
 */
/** `hours` is "" when the airline doesn't publish them (Delta): show no hours then, never a guess. */
export const MILITARY_CALL_DESKS: Record<string, { phone: string; desk: string; hours: string; checked: boolean }> = {
  DL: { phone: "+18002211212", desk: "Delta Reservations (ask for the active-duty military fare)", hours: "", checked: true }, // hours not stated on Delta's military pages
  AA: { phone: "+18004337300", desk: "American Airlines Reservations", hours: "24 hours", checked: true },
  AS: { phone: "+18002527522", desk: "Alaska Airlines Reservations", hours: "24/7", checked: true },
  HA: { phone: "+18003675320", desk: "Hawaiian Airlines Reservations", hours: "24 hours, 7 days", checked: true },
  B6: { phone: "+18005382583", desk: "JetBlue (1-800-JETBLUE)", hours: "24 hours", checked: true },
  WN: { phone: "+18004359792", desk: "Southwest Airlines", hours: "24 hours", checked: true },
};

/** Airlines whose veteran fare can only be booked by phone or chat (JetBlue: "not available with any other booking method"). */
export const VETERAN_PHONE_ONLY = new Set(["B6"]);

/** "none": nothing to join; "free": free WeSalute; "paid": WeSalute+; "either": free for less, paid for more. */
export type Membership = "none" | "free" | "paid" | "either";
export type ClaimLine = { line: string; membership: Membership };

/**
 * A spouse or dependent child of a member: what they get flying with the member (same reservation) and flying alone,
 * and what they show. "Not stated" = the airline's pages don't say; never a guess. (Travel Benefits Hub, PM 28 Nov.)
 */
export type SpouseLine = { withMember: string; alone: string; show: string };

/**
 * How to claim the perk, in one short line per status (UI/UX, 26 Nov: Travel mockup). Written from the research
 * above (how_to_book, veterans_note, bags_leisure, verification, quick), not new facts: when those change, change these.
 * `retiree` only where the airline's own page names retirees with a perk (JetBlue, Allegiant, Avelo, Air Canada,
 * Cape Air); everywhere else a retiree gets the veteran line. Alaska/Hawaiian and Breeze name retirees only to
 * exclude them, which the veteran line already covers.
 */
export const MILITARY_CLAIM: Record<string, { veteran: ClaimLine; active: ClaimLine; spouse: SpouseLine; retiree?: ClaimLine }> = {
  DL: { veteran: { line: "No veteran perk", membership: "none" }, active: { line: "Phone only: ask Delta Reservations for the military fare", membership: "none" },
    spouse: { withMember: "Not stated for flights; Delta Vacations' discount covers companions on the member's booking", alone: "Not stated", show: "Not stated" } },
  UA: { veteran: { line: "No veteran perk", membership: "none" }, active: { line: "Verify in MileagePlus, then book online", membership: "none" },
    spouse: { withMember: "The member's 5% fare and 3 free bags, on the same reservation", alone: "Normal bag allowance without orders", show: "Not stated" } },
  AA: { veteran: { line: "No veteran perk on flights", membership: "none" }, active: { line: "Phone only: ask Reservations (some routes)", membership: "none" },
    spouse: { withMember: "Admirals Club with a member in uniform; no bag perk", alone: "No perk on personal trips", show: "Military Dependent ID and the orders, on orders only" } },
  AS: { veteran: { line: "Paid WeSalute+ and a linked Atmos account; not Saver fares", membership: "paid" }, active: { line: "Phone only: call Alaska Reservations", membership: "none" },
    spouse: { withMember: "2 free bags at 50 lb on the same reservation; 15% off onboard food", alone: "Not stated", show: "Uniformed Services dependent ID marked 'active' (age 10 and over)" } },
  HA: { veteran: { line: "Paid WeSalute+ and a linked Atmos account; not Saver fares", membership: "paid" }, active: { line: "Phone only: call Hawaiian Reservations", membership: "none" },
    spouse: { withMember: "2 free bags at 50 lb on the same reservation; 15% off onboard food", alone: "Not stated", show: "Uniformed Services dependent ID marked 'active' (age 10 and over)" } },
  B6: { veteran: { line: "Paid WeSalute+, then chat or call JetBlue; ask for the 2 bags", membership: "paid" }, active: { line: "Chat or call JetBlue for the MIL fare", membership: "none" },
    spouse: { withMember: "The member's 5% fare and 2 free bags, on the same reservation", alone: "Not stated for personal trips", show: "Military Dependent ID (stated for duty trips)" },
    retiree: { line: "Paid WeSalute+, then chat or call JetBlue; ask for the 2 bags", membership: "paid" } },
  WN: { veteran: { line: "No veteran perk", membership: "none" }, active: { line: "Phone only: call Southwest for the military fare", membership: "none" },
    spouse: { withMember: "Military fare by phone (authorized dependents); bags not stated", alone: "Military fare by phone; normal bag fees", show: "ID showing active-duty dependent status (age 12 and over)" } },
  F9: { veteran: { line: "No veteran perk", membership: "none" }, active: { line: "Verify with ID.me in the Frontier app", membership: "none" },
    spouse: { withMember: "The member's 2 free bags and carry-on, on the same itinerary", alone: "Normal fees", show: "Nothing: the member verifies with ID.me" } },
  G4: { veteran: { line: "Show DD-214 or VA ID at the counter", membership: "none" }, active: { line: "Show military ID at the counter", membership: "none" },
    spouse: { withMember: "The member's free bags and priority boarding, on the same reservation", alone: "Not covered: the member must be on the reservation", show: "DD Form 1173 or 1173-1; children under 10 need no ID" },
    retiree: { line: "Covered as a veteran: show your ID at the counter", membership: "none" } },
  SY: { veteran: { line: "No veteran perk", membership: "none" }, active: { line: "Show your CAC at the counter for free bags", membership: "none" },
    spouse: { withMember: "Normal fees", alone: "Normal fees", show: "Nothing" } },
  MX: { veteran: { line: "Free WeSalute code (book by Dec 4)", membership: "free" }, active: { line: "Free WeSalute code (book by Dec 4); ID at the counter for bags", membership: "free" },
    spouse: { withMember: "The WeSalute 15% fare (immediate family); no free bags", alone: "The WeSalute 15% fare (immediate family); no free bags", show: "Your own WeSalute code at booking" } },
  XP: { veteran: { line: "Free WeSalute for 15%, paid WeSalute+ for 30%", membership: "either" }, active: { line: "Free WeSalute for 15%, paid WeSalute+ for 30%", membership: "either" },
    spouse: { withMember: "WeSalute+ covers immediate family (WeSalute's terms; Avelo's page doesn't say); bags not stated", alone: "WeSalute+ covers immediate family (WeSalute's terms)", show: "Nothing: the price is built in from WeSalute's link" },
    retiree: { line: "Free WeSalute for 15%, paid WeSalute+ for 30%; no free bags", membership: "either" } },
  "9K": { veteran: { line: "Retirees only: show your ID at check-in; Cape Air must fly first", membership: "none" }, active: { line: "Show military ID at check-in; Cape Air must fly first", membership: "none" },
    spouse: { withMember: "Free standard bags with a Dependent ID", alone: "Free standard bags with a Dependent ID", show: "Military Dependent ID" },
    retiree: { line: "Show your military ID at check-in; Cape Air must fly first", membership: "none" } },
  AC: { veteran: { line: "Retirees only: check in with no bag, then show ID to an agent", membership: "none" }, active: { line: "Check in with no bag, then show military ID to an agent", membership: "none" },
    spouse: { withMember: "Not covered: spouses and family pay normal fees", alone: "Not covered", show: "Nothing" },
    retiree: { line: "Check in with no bag, then show ID to an agent; Air Canada doesn't list which U.S. IDs it takes", membership: "none" } },
  // Low confidence (PM, 28 Nov): the line itself says the two pages disagree. No badge, as neither page says whether free WeSalute is enough.
  LH: { veteran: { line: "Via WeSalute; Lufthansa and WeSalute disagree on where to book", membership: "none" }, active: { line: "Via WeSalute; Lufthansa and WeSalute disagree on where to book", membership: "none" },
    spouse: { withMember: "Up to 8 travellers on the member's WeSalute booking", alone: "A spouse can enrol in WeSalute as next of kin", show: "Nothing: WeSalute checks at enrolment" } },
};

/** Boarding and lounge, per status, in place of reading them out of other_perks. "None stated" = the pages name none. */
export type PerStatus = { active: string; veteran: string; spouse: string; retiree?: string };
export const MILITARY_BOARDING: Record<string, PerStatus> = {
  DL: { active: "Early boarding", veteran: "None stated", spouse: "Not stated" },
  UA: { active: "Pre-boarding", veteran: "None", spouse: "Not stated" },
  AA: { active: "Not confirmed", veteran: "None stated", spouse: "Not stated" },
  AS: { active: "Gate agents offer early boarding", veteran: "None stated", spouse: "Not stated" },
  HA: { active: "Gate agents offer early boarding", veteran: "None stated", spouse: "Not stated" },
  B6: { active: "None stated", veteran: "None stated", spouse: "None stated" },
  WN: { active: "Priority Boarding, just before Group 1", veteran: "None", spouse: "Not stated" },
  F9: { active: "None stated", veteran: "None", spouse: "None stated" },
  G4: { active: "Priority boarding", veteran: "Priority boarding", spouse: "Priority boarding on the member's itinerary", retiree: "Priority boarding" },
  SY: { active: "Early boarding per a Sun Country blog post; its help center doesn't confirm it", veteran: "None", spouse: "None" },
  MX: { active: "Pre-boarding with military ID", veteran: "Not confirmed", spouse: "Not confirmed" },
  XP: { active: "Priority boarding", veteran: "None (active duty only)", spouse: "Not stated", retiree: "None (active duty only)" },
  "9K": { active: "None stated", veteran: "None stated", spouse: "None stated", retiree: "None stated" },
  AC: { active: "None stated", veteran: "None stated", spouse: "None stated", retiree: "None stated" },
  LH: { active: "None stated", veteran: "None stated", spouse: "None stated" },
};
export const MILITARY_LOUNGE: Record<string, PerStatus> = {
  DL: { active: "None stated", veteran: "None stated", spouse: "None stated" },
  UA: { active: "United Club if there's space and you meet its access rules (United's wording is vague)", veteran: "None stated", spouse: "Not stated" },
  AA: { active: "Free Admirals Club in uniform with a same-day American-operated boarding pass; bring immediate family or up to 2 guests", veteran: "None stated", spouse: "With the member in uniform (spouse, domestic partner, children under 18)" },
  AS: { active: "Discounted Alaska Lounge day pass on paid or award tickets (price not published); free on SATO official travel, space available", veteran: "None stated", spouse: "Not stated" },
  HA: { active: "Discounted lounge day pass with military ID; free on SATO official travel", veteran: "None stated", spouse: "Not stated" },
  B6: { active: "None stated", veteran: "None stated", spouse: "None stated" },
  WN: { active: "None stated", veteran: "None stated", spouse: "None stated" },
  F9: { active: "None stated", veteran: "None stated", spouse: "None stated" },
  G4: { active: "None stated", veteran: "None stated", spouse: "None stated", retiree: "None stated" },
  SY: { active: "None stated", veteran: "None stated", spouse: "None stated" },
  MX: { active: "None stated", veteran: "None stated", spouse: "None stated" },
  XP: { active: "None stated", veteran: "None stated", spouse: "None stated", retiree: "None stated" },
  "9K": { active: "None stated", veteran: "None stated", spouse: "None stated", retiree: "None stated" },
  AC: { active: "None stated", veteran: "None stated", spouse: "None stated", retiree: "None stated" },
  LH: { active: "None stated", veteran: "None stated", spouse: "None stated" },
};

/**
 * Plain public text for the Travel Benefits Hub: one or two sentences per status, free of research notes and source
 * tags. The notes and sources stay in MILITARY_AIRLINES (military_fare_details, veterans_note, sources). Same facts,
 * nothing new: when a row changes, change these. Spirit (stopped flying) and SATO/DTS (official travel) aren't here.
 */
export const MILITARY_PUBLIC: Record<string, PerStatus> = {
  DL: {
    active: "A military fare by phone through Delta Reservations; Delta publishes no percentage. On personal trips, 2 free bags at 50 lb in Main (3 in Premium Select and up), and early boarding.",
    veteran: "No veteran fare or bag perk; Delta's military pages cover active members only.",
    spouse: "Delta's pages don't state a flight perk for family. Delta Vacations' military discount covers companions on the member's booking.",
  },
  UA: {
    active: "5% off select United fares online once you verify in MileagePlus (not Basic Economy). 3 free bags at 70 lb on personal trips, and pre-boarding.",
    veteran: "No flight discount or bag perk. United Vacations has a package discount for active duty and veterans.",
    spouse: "On the member's reservation: the same 5% fare and 3 free bags. Flying alone without orders: the normal allowance.",
  },
  AA: {
    active: "A military fare by phone on some routes. 3 free bags at 50 lb on personal trips, and free Admirals Club entry in uniform on a same-day American flight.",
    veteran: "No flight discount or bag perk. Paid WeSalute+ gives 10% off the hotel and car part of American Airlines Vacations packages.",
    spouse: "No bag perk on personal trips. Family can join a member in uniform at the Admirals Club.",
  },
  AS: {
    active: "A military fare by phone in some markets. Free bags on personal trips (the bag table says up to 5 at 70 lb), early boarding, a discounted lounge day pass and 15% off onboard food.",
    veteran: "5% off base fares with paid WeSalute+ and a linked Atmos Rewards account, through WeSalute's portal (not Saver fares). No bag perk.",
    spouse: "On the member's reservation: 2 free bags at 50 lb, and 15% off onboard food when travelling with the member. Flying alone: not stated.",
  },
  HA: {
    active: "Alaska's military programme: a military fare by phone in some markets, free bags on personal trips, early boarding, a discounted lounge day pass and 15% off onboard food. Search Hawaiian flights as AS.",
    veteran: "5% off base fares with paid WeSalute+ and a linked Atmos Rewards account, through WeSalute's portal (not Saver fares). No bag perk.",
    spouse: "On the member's reservation: 2 free bags at 50 lb, and 15% off onboard food when travelling with the member. Flying alone: not stated.",
  },
  B6: {
    active: "5% off the base fare by chat or phone (the MIL fare), and 2 free bags at 50 lb on personal trips.",
    veteran: "With paid WeSalute+: 5% off the base fare and 2 free bags at 50 lb, booked only by chat or phone with your member ID.",
    spouse: "On the member's reservation: the same 5% fare and 2 free bags. WeSalute+ also covers families.",
    retiree: "With paid WeSalute+: 5% off the base fare and 2 free bags at 50 lb, booked only by chat or phone with your member ID.",
  },
  WN: {
    active: "A military fare by phone or at the counter (no percentage published). The 1st and 2nd bags free on mainland flights, and Priority Boarding.",
    veteran: "No veteran fare, bag perk or early boarding.",
    spouse: "Authorized dependents can get the military fare by phone. Flying without the member, they pay normal bag fees.",
  },
  F9: {
    active: "No military fare. 2 free checked bags, a carry-on and a personal item, after you verify with ID.me in the Frontier app.",
    veteran: "No veteran perk.",
    spouse: "Covered only when travelling with the member on the same itinerary.",
  },
  G4: {
    active: "No percentage-off fare. 2 free checked bags, a carry-on, a personal item, a pet in the cabin and priority boarding, plus no change fees when orders change.",
    veteran: "2 free checked bags, a carry-on, a personal item, a pet in the cabin and priority boarding on domestic flights. Show a DD-214, veteran ID card or a driver's license with a veteran mark.",
    spouse: "The same as the member, on the member's reservation. Show DD Form 1173 or 1173-1.",
    retiree: "Covered as a veteran: the same free bags and priority boarding.",
  },
  SY: {
    active: "No military fare. 2 free checked bags up to 100 lb and a carry-on.",
    veteran: "No veteran perk; Sun Country says standard bag fees apply to veterans.",
    spouse: "No perk; companions and dependents pay standard fees.",
  },
  MX: {
    active: "15% off round trips with a free WeSalute code (book by Dec 4, 2026). 2 free checked bags and a carry-on, and pre-boarding.",
    veteran: "15% off round trips with a free WeSalute code (book by Dec 4, 2026). No free bags.",
    spouse: "The WeSalute 15% fare covers immediate family. No free bags.",
  },
  XP: {
    active: "15% off with free WeSalute or 30% off with paid WeSalute+, booked from WeSalute's link. 2 free checked bags and a carry-on, and priority boarding.",
    veteran: "15% off with free WeSalute or 30% off with paid WeSalute+, booked from WeSalute's link. No free bags or priority boarding.",
    spouse: "WeSalute says WeSalute+ covers immediate family; Avelo's page doesn't say.",
    retiree: "15% off with free WeSalute or 30% off with paid WeSalute+. No free bags or priority boarding.",
  },
  "9K": {
    active: "No military fare. Standard bag fees waived with a military ID, when Cape Air flies the first flight on the ticket.",
    veteran: "No perk unless you're a retiree.",
    spouse: "Standard bag fees waived with a Dependent ID, when Cape Air flies the first flight.",
    retiree: "Standard bag fees waived with a military ID, when Cape Air flies the first flight on the ticket.",
  },
  AC: {
    active: "No military fare. 3 free checked bags at 70 lb on Air Canada-operated itineraries; check in with no bag, then show your ID to an agent.",
    veteran: "No perk unless you're a retiree.",
    spouse: "No perk; spouses and family pay normal fees.",
    retiree: "3 free checked bags at 70 lb on Air Canada-operated itineraries. Air Canada doesn't list which U.S. IDs it accepts, so ask first.",
  },
  LH: {
    active: "Up to 5% off the base fare through WeSalute, on Lufthansa flights from the U.S. Lufthansa and WeSalute disagree on where to book, so check both.",
    veteran: "Up to 5% off the base fare through WeSalute, on Lufthansa flights from the U.S. Lufthansa and WeSalute disagree on where to book, so check both.",
    spouse: "Up to 8 travellers on one WeSalute booking; a spouse can also enrol as next of kin.",
  },
};

/**
 * What everyone else pays for the 1st and 2nd checked bag (US domestic, standard fare, paid ahead online), in USD,
 * from the airline's own bag page. null = we couldn't read it there; never a guess. `note` says what the price
 * assumes (when it rises at the airport, fare types that include bags). For the "you save $X on bags" line.
 */
export type BagFees = { first: number | null; second: number | null; note: string; source: string; verified: string };
export const MILITARY_BAG_FEES: Record<string, BagFees> = {
  DL: { first: 45, second: 55, note: "Each way within the US, up to 50 lb. Lower fees may apply to tickets bought earlier.", source: "https://www.delta.com/us/en/baggage/overview", verified: "2026-11-26" },
  UA: { first: null, second: null, note: "united.com didn't load for us; check United's bag fee calculator.", source: "https://www.united.com/en/us/fly/baggage/checked-bags.html", verified: "2026-11-26" },
  AA: { first: 45, second: 55, note: "Main Cabin in the US, prepaid on aa.com or the app ($50/$60 at the airport); tickets bought on or after Apr 9, 2026. Basic Economy costs more ($50/$60 prepaid). From American's newsroom.", source: "https://news.aa.com/news/news-details/2026/American-Airlines-updates-bag-fees-and-Basic-Economy-fares-OPS-POL-04/default.aspx", verified: "2026-11-26" },
  AS: { first: 45, second: 55, note: "North America, ticketed on or after Apr 10, 2026; one price (no online discount). Within Hawaii $30/$40. From Alaska's newsroom.", source: "https://news.alaskaair.com/on-the-record/update-on-bag-fees/", verified: "2026-11-26" },
  HA: { first: 45, second: 55, note: "Mainland to or from Hawaii, ticketed on or after Apr 10, 2026; within Hawaii $30/$40. From Alaska's newsroom.", source: "https://news.alaskaair.com/on-the-record/update-on-bag-fees/", verified: "2026-11-26" },
  B6: { first: 50, second: 70, note: "Prepaid 24+ hours ahead, off-peak, US and nearby. Peak (26 Nov to 31 Dec 2026) is $55/$75; more within 24 hours.", source: "https://www.jetblue.com/legal/fees", verified: "2026-11-26" },
  WN: { first: 45, second: 55, note: "U.S. mainland, Basic and Choice fares, booked on or after Apr 9, 2026 ($35/$45 if booked before). Choice Extra includes 2 bags.", source: "https://www.southwest.com/bagpolicy/", verified: "2026-11-26" },
  F9: { first: null, second: null, note: "Frontier prices bags by date and when you buy (Bag Price Checker). Its checked-bag limit is 40 lb.", source: "https://www.flyfrontier.com/optional-services", verified: "2026-11-26" },
  G4: { first: null, second: null, note: "Allegiant prices bags by route and when you add them; cheaper before the airport.", source: "https://www.allegiantair.com/popup/optional-services-fees", verified: "2026-11-26" },
  SY: { first: null, second: null, note: "Sun Country's fee page didn't load for us; cheapest at booking, plus $10 at the gate.", source: "https://www.suncountry.com/bags-optional-services", verified: "2026-11-26" },
  MX: { first: null, second: null, note: "Breeze prices bags by fare and route; $75 if airport staff add it.", source: "https://www.flybreeze.com/fly-with-us/bag-pricing", verified: "2026-11-26" },
  XP: { first: 59, second: 59, note: "From $59 to $75 per bag each way, by when you add it; cheapest at booking.", source: "https://www.aveloair.com/optional-services", verified: "2026-11-26" },
  "9K": { first: null, second: null, note: "By route for tickets issued from 12 Aug 2026: $30/$40 to $40/$50 ($30/$40 before).", source: "https://www.capeair.com/baggage/", verified: "2026-11-28" },
};

export const airlineByIata =(iata: string): MilitaryAirline | undefined =>
  MILITARY_AIRLINES.find((a) => a.iata && a.iata === iata.trim().toUpperCase());

/** What a traveler of this status gets on this airline, in a few words, and whether only a phone call (or chat) gets the fare. */
export function perkFor(a: MilitaryAirline, status: TravelerStatus) {
  const flying = a.quick.status === "operating";
  const fare = status === "active" ? a.quick.active_duty_fare : a.quick.veteran_fare;
  const bags = status === "active" ? a.quick.active_duty_bags_personal : a.quick.veteran_free_bags;
  const phoneOnly = flying && (status === "active" ? !!MILITARY_CALL_DESKS[a.iata] : VETERAN_PHONE_ONLY.has(a.iata));
  return {
    iata: a.iata,
    airline: a.airline,
    flying,
    fare,
    bags,
    phoneOnly,
    claim: MILITARY_CLAIM[a.iata]?.[status === "active" ? "active" : "veteran"] ?? null,
    bagFees: MILITARY_BAG_FEES[a.iata] ?? null,
    stacking: a.stacking,
    howToBook: a.how_to_book,
    bookingUrl: a.booking_url,
    confidence: a.confidence,
    lastVerified: a.last_verified,
  };
}
export type MilitaryPerk = ReturnType<typeof perkFor>;

/**
 * Perks we could only read in a search-engine snippet because the airline's page blocked us (403). The hub is public
 * and indexable, so these never appear as a flat fact: show them with "Check with the airline", or leave them off.
 * (PM, 28 Nov.) Re-read the airline's page and move a line into the tables above once it's confirmed.
 */
export const MILITARY_CHECK: Record<string, Partial<PerStatus>> = {
  AA: { active: "American may board active-duty members with ID in Group 1. Check with American." },
  MX: {
    veteran: "Breeze may give veterans pre-boarding with a military ID and 20% off onboard food and drinks. Check with Breeze.",
    spouse: "Breeze may let family pre-board with a veteran. Check with Breeze.",
  },
};

/** Hub statuses: a retiree falls back to the veteran line wherever the airline doesn't name retirees. */
export type HubStatus = "active" | "veteran" | "spouse" | "retiree";
/** Everything the Travel Benefits Hub shows for one airline and one status, from the tables above. */
export function hubFor(iata: string, status: HubStatus) {
  const pick = (t: PerStatus | undefined) => (t ? (status === "retiree" ? t.retiree ?? t.veteran : t[status]) : "Not stated");
  const claim = MILITARY_CLAIM[iata];
  return {
    iata,
    text: pick(MILITARY_PUBLIC[iata]),
    boarding: pick(MILITARY_BOARDING[iata]),
    lounge: pick(MILITARY_LOUNGE[iata]),
    claim: !claim ? null : status === "spouse" ? null : status === "retiree" ? claim.retiree ?? claim.veteran : claim[status],
    spouse: status === "spouse" ? claim?.spouse ?? null : null,
    retireeNamed: !!claim?.retiree,
    /** Unconfirmed perk for this status, to show with its own "Check with the airline" note; null when there's none. */
    check: (status === "retiree" ? MILITARY_CHECK[iata]?.retiree ?? MILITARY_CHECK[iata]?.veteran : MILITARY_CHECK[iata]?.[status]) ?? null,
  };
}
