import { useEffect } from "react";
import { Switch, Route, Router, Redirect, useLocation } from "wouter";
import { queryClient } from "./lib/queryClient";
import { QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ThemeProvider } from "@/lib/theme";
import { AdminAuthProvider } from "@/lib/admin-auth";
import { HelpChat } from "@/components/HelpChat";
import NotFound from "@/pages/not-found";
import Home from "@/pages/Home";
import Agenda from "@/pages/Agenda";
import DigitalExperience from "@/pages/DigitalExperience";
import RadioPage from "@/pages/Radio";
import RadioEmbed from "@/pages/RadioEmbed";
import { RadioGate } from "@/components/RadioBreak";
import RadioROS from "@/pages/RadioROS";
import HelpDesk from "@/pages/HelpDesk";
import Booth from "@/pages/Booth";
import Program from "@/pages/Program";
import GuestInvite from "@/pages/GuestInvite";
import Events from "@/pages/Events";
import Admin from "@/pages/Admin";
import MyStudio from "@/pages/MyStudio";
import StreamIn from "@/pages/StreamIn";
import HostDashboard from "@/pages/HostDashboard";
import Landing from "@/pages/Landing";
import EventRoute from "@/pages/EventPage";
import Faq from "@/pages/Faq";
import HelpYoutube from "@/pages/HelpYoutube";
import HelpFacebook from "@/pages/HelpFacebook";
import ReviewLogin from "@/pages/ReviewLogin";
import HelpZoom from "@/pages/HelpZoom";
import HelpSendRecording from "@/pages/HelpSendRecording";
import HelpZoomStory from "@/pages/HelpZoomStory";
import HelpPodcast from "@/pages/HelpPodcast";
import HelpIndex from "@/pages/HelpIndex";
import HelpRooms from "@/pages/HelpRooms";
import HelpBooth from "@/pages/HelpBooth";
import HelpLibrary from "@/pages/HelpLibrary";
import HelpPostify from "@/pages/HelpPostify";
import HelpAccount from "@/pages/HelpAccount";
import HelpCredits from "@/pages/HelpCredits";
import HelpSmartlink from "@/pages/HelpSmartlink";
import HelpGuests from "@/pages/HelpGuests";
import HelpStats from "@/pages/HelpStats";
import HelpGuidePage from "@/pages/HelpGuidePage";
import Discover from "@/pages/Discover";
import Directory from "@/pages/Directory";
import PodcastPage from "@/pages/PodcastPage";
import BioPublicPage from "@/pages/BioPublicPage";
import BioBrandsPage from "@/pages/BioBrandsPage";
import ShowSite, { ShowEpisode } from "@/pages/ShowSite";
import LivePage from "@/pages/LivePage";
import BookPage, { BookingManage } from "@/pages/BookPage";
import BioFamilyPage from "@/pages/BioFamilyPage";
import PromoDiscovery from "@/pages/PromoDiscovery";
import Prepare from "@/pages/Prepare";
import Platform from "@/pages/Platform";
import AboutUs from "@/pages/AboutUs";
import TravelBenefits from "@/pages/TravelBenefits";
import Headshot from "@/pages/Headshot";
import Keepsake from "@/pages/Keepsake";
import TextAlerts from "@/pages/TextAlerts";
import Survey from "@/pages/Survey";
import Watchfloor from "@/pages/Watchfloor";
import EventAbout from "@/pages/EventAbout";
import Studio from "@/pages/Studio";
import StudioComposite from "@/pages/StudioComposite";
import RoomComposite from "@/pages/RoomComposite";
import StudioControl from "@/pages/StudioControl";
import Watch from "@/pages/Watch";
import Magazine from "@/pages/Magazine";
import CreatorEdition from "@/pages/CreatorEdition";
import PressRelease from "@/pages/PressRelease";
import Rethink from "@/pages/Rethink";
import { PrivacyPolicy, TermsOfService } from "@/pages/Legal";
import NationalMilitaryPodcastDay from "@/pages/NationalMilitaryPodcastDay";
import SponsorVFW from "@/pages/SponsorVFW";
import Sponsor from "@/pages/Sponsor";
import ForBrands from "@/pages/ForBrands";
import Tour from "@/pages/Tour";
import Pricing from "@/pages/Pricing";
import Features from "@/pages/Features";
import Connect from "@/pages/Connect";
import BlackFriday from "@/pages/BlackFriday";
import { foundingOpen } from "@shared/tokens";
import LiveApp from "@/pages/live/LiveApp";

/**
 * Client-side navigation keeps the old scroll position by default. Every
 * route change goes to the top of the new page, or to the element named in
 * the URL hash (retrying briefly so data-driven sections can render first).
 */
function ScrollManager() {
  const [location] = useLocation();
  useEffect(() => {
    const hash = window.location.hash.replace(/^#/, "");
    if (!hash || hash.startsWith("/")) {
      window.scrollTo({ top: 0, left: 0, behavior: "auto" });
      return;
    }
    let cancelled = false;
    const tryScroll = (attempt: number) => {
      if (cancelled) return;
      const el = document.getElementById(hash);
      if (el) {
        el.scrollIntoView({ behavior: "smooth", block: "start" });
        return;
      }
      if (attempt < 8) setTimeout(() => tryScroll(attempt + 1), 120 * (attempt + 1));
    };
    tryScroll(0);
    return () => {
      cancelled = true;
    };
  }, [location]);
  return null;
}

function AppRouter() {
  return (
    <Switch>
      {/* "/" is the featured event's landing page while there's one event;
          it becomes the events hub once there are several. */}
      <Route path="/">{() => <Platform />}</Route>
      <Route path="/marathon">{() => <Landing />}</Route>
      <Route path="/event/:slug/agenda">{(params) => <Agenda slug={params.slug} />}</Route>
      <Route path="/event/:slug/schedule">{(params) => <Home slug={params.slug} />}</Route>
      {/* A member's own event gets its own page; ours keep Landing (24 Nov). */}
      <Route path="/event/:slug">{(params) => <EventRoute slug={params.slug} />}</Route>
      <Route path="/events">{() => <Events />}</Route>
      <Route path="/schedule">{() => <Home />}</Route>
      <Route path="/agenda">{() => <Agenda />}</Route>
      <Route path="/radio/embed">{() => <RadioGate kind="embed"><RadioEmbed /></RadioGate>}</Route>
      <Route path="/radio">{() => <RadioGate><RadioPage /></RadioGate>}</Route>
      <Route path="/radio/book">{() => <RadioGate><DigitalExperience /></RadioGate>}</Route>
      {/* Its earlier names (Digital Experience, Digital Bureau, Live From Anywhere): links already sent keep working. */}
      <Route path="/live-from-anywhere">{() => { window.location.replace(`/radio/book${window.location.search}`); return null; }}</Route>
      <Route path="/digital-bureau">{() => { window.location.replace(`/radio/book${window.location.search}`); return null; }}</Route>
      <Route path="/digital-experience">{() => { window.location.replace(`/radio/book${window.location.search}`); return null; }}</Route>
      <Route path="/booth/:id">{(params) => <RadioGate kind="booth"><Booth id={params.id} /></RadioGate>}</Route>
      <Route path="/dx/program">{() => <Program />}</Route>
      <Route path="/faq">{() => <Faq />}</Route>
      <Route path="/review">{() => <ReviewLogin />}</Route>
      <Route path="/help">{() => <HelpIndex />}</Route>
      <Route path="/discover">{() => <Discover />}</Route>
      <Route path="/promo/discovery">{() => <PromoDiscovery />}</Route>
      {/* The address read on air: short to say, and counted as on-air when it lands. */}
      <Route path="/find">{() => { if (typeof window !== "undefined") window.location.replace("/discover?src=on-air"); return null; }}</Route>
      <Route path="/help/youtube">{() => <HelpYoutube />}</Route>
      <Route path="/help/facebook">{() => <HelpFacebook />}</Route>
      <Route path="/help/zoom">{() => <HelpZoom />}</Route>
      <Route path="/help/send-a-recording">{() => <HelpSendRecording />}</Route>
      <Route path="/help/zoom-story">{() => <HelpZoomStory />}</Route>
      <Route path="/help/podcast">{() => <HelpPodcast />}</Route>
      <Route path="/help/studio">{() => <HelpRooms />}</Route>
      <Route path="/help/rooms">{() => <Redirect to={`/help/studio${window.location.hash}`} replace />}</Route>
      <Route path="/help/booth">{() => <RadioGate><HelpBooth /></RadioGate>}</Route>
      <Route path="/help/library">{() => <HelpLibrary />}</Route>
      <Route path="/help/postify">{() => <HelpPostify />}</Route>
      <Route path="/help/account">{() => <HelpAccount />}</Route>
      <Route path="/help/credits">{() => <HelpCredits />}</Route>
      <Route path="/help/smartlink">{() => <HelpSmartlink />}</Route>
      <Route path="/help/guests">{() => <HelpGuests />}</Route>
      <Route path="/help/stats">{() => <HelpStats />}</Route>
      {/* The rebuilt articles (help template, 22 Dec): one per task, from client/src/lib/helpGuides.ts. */}
      <Route path="/help/:slug">{(p) => <HelpGuidePage slug={p.slug} />}</Route>
      {/* Registered on the Google OAuth consent screen — these URLs are
          load-bearing for verification, so don't rename them. */}
      <Route path="/policy">{() => <PrivacyPolicy />}</Route>
      <Route path="/privacy">{() => <PrivacyPolicy />}</Route>
      <Route path="/terms">{() => <TermsOfService />}</Route>
      <Route path="/prepare">{() => <Prepare />}</Route>
      <Route path="/platform">{() => <Platform />}</Route>
      <Route path="/about-us">{() => <AboutUs />}</Route>
      <Route path="/podcast-one-pitch">{() => <Platform pitch />}</Route>
      <Route path="/headshot/:token">{(p) => <Headshot token={p.token} />}</Route>
      <Route path="/watchfloor">{() => <Watchfloor />}</Route>
      <Route path="/studio-platform">{() => <Watchfloor />}</Route>
      <Route path="/about">{() => <EventAbout />}</Route>
      <Route path="/event/:slug/about">{(params) => <EventAbout slug={params.slug} />}</Route>
      <Route path="/studio/composite">{() => <StudioComposite />}</Route>
      <Route path="/room/composite/:k">{(p) => <RoomComposite k={p.k} />}</Route>
      <Route path="/studio/control">{() => <StudioControl />}</Route>
      <Route path="/watch">{() => <Watch />}</Route>
      <Route path="/keepsake">{() => <Keepsake />}</Route>
      <Route path="/2027">{() => <Keepsake next />}</Route>
      <Route path="/rethink">{() => <Rethink />}</Route>
      <Route path="/text-alerts">{() => <TextAlerts />}</Route>
      <Route path="/survey/:token">{(p) => <Survey token={p.token} />}</Route>
      <Route path="/guest-invite/:token">{(p) => <GuestInvite token={p.token} />}</Route>
      <Route path="/podcast-one-press-release">{() => <PressRelease />}</Route>
      <Route path="/magazine">{() => <Magazine />}</Route>
      <Route path="/creator-edition">{() => <CreatorEdition />}</Route>
      <Route path="/military-travel-benefits">{() => <TravelBenefits />}</Route>
      <Route path="/magazine/:slug">{(p) => <Magazine slug={p.slug} />}</Route>
      <Route path="/event/:slug/watch">{(params) => <Watch slug={params.slug} />}</Route>
      <Route path="/directory">{() => <Directory />}</Route>
      <Route path="/directory/:slug">{(p) => <Directory slug={p.slug} />}</Route>
      <Route path="/podcast/:slug">{(p) => <PodcastPage slug={p.slug} />}</Route>
      <Route path="/stream-in">{() => <StreamIn />}</Route>
      {/* The creator's studio was "the Room" until 21 Nov 2026; old links and invites land on /my-studio (vercel.json 301s them too). */}
      <Route path="/room">{() => <Redirect to="/my-studio" replace />}</Route>
      <Route path="/room/join/:token">{(p) => <Redirect to={`/my-studio/join/${p.token}`} replace />}</Route>
      <Route path="/my-studio">{() => <MyStudio />}</Route>
      <Route path="/my-studio/join/:token">{(p) => <MyStudio invite={p.token} />}</Route>
      <Route path="/studio">{() => <Studio />}</Route>
      {/* The name people actually say. Same page. */}
      <Route path="/green-room">{() => <Studio />}</Route>
      <Route path="/greenroom">{() => <Studio />}</Route>
      <Route path="/event/:slug/studio">{(params) => <Studio slug={params.slug} />}</Route>
      <Route path="/admin/radio-ros">{() => <RadioROS />}</Route>
      <Route path="/admin/help-desk">{() => <HelpDesk />}</Route>
      <Route path="/admin">{() => <Admin />}</Route>
      <Route path="/admin/e/:id">{(p) => <Admin eventId={p.id} />}</Route>
      <Route path="/admin/e/:id/:tab">{(p) => <Admin eventId={p.id} tab={p.tab} />}</Route>
      <Route path="/admin/:tab">{(p) => <Admin tab={p.tab} />}</Route>
      {/* Military Voices LIVE (phase 1, 26 Nov 2026): Production Command and client portals, behind live:on. */}
      <Route path="/live" nest>{() => <LiveApp />}</Route>
      <Route path="/national-military-podcast-day">{() => <NationalMilitaryPodcastDay />}</Route>
      {/* Unlisted: a sponsorship proposal delivered by URL, not linked in nav. */}
      <Route path="/sponsor">{() => <Sponsor />}</Route>
      <Route path="/for-brands">{() => <ForBrands />}</Route>
      <Route path="/tour">{() => <Tour />}</Route>
      <Route path="/pricing">{() => <Pricing />}</Route>
      <Route path="/features">{() => <Features />}</Route>
      {/* Claude and ChatGPT's consent page (connector, 28 Nov); the sign-in service sends people here. */}
      <Route path="/connect">{() => <Connect />}</Route>
      {/* Founding Members 2026 closed on 6 Dec: the page gives way to Pricing. The server does the same on a full load; this
          is for an address opened inside the app, such as from an old tab. */}
      <Route path="/black-friday">{() => (foundingOpen() ? <BlackFriday /> : <Redirect to="/pricing" replace />)}</Route>
      <Route path="/vfw">{() => <SponsorVFW />}</Route>
      {/* Each screen has its own address, so a tab can be linked, bookmarked
          and reached with the back button. /host/dashboard stays the home
          screen and every old link to it still lands. */}
      <Route path="/host/dashboard">{() => <HostDashboard />}</Route>
      <Route path="/host/dashboard/:tab">{(p) => <HostDashboard tab={p.tab} />}</Route>
      {/* Short form, as sent in emails (23 Nov: Frank's Zoom/Library links used /dash/…). */}
      <Route path="/dash">{() => <HostDashboard />}</Route>
      <Route path="/dash/:tab">{(p) => <HostDashboard tab={p.tab} />}</Route>
      {/* A podcaster's page: militaryvoices.io/<handle>. Last, so every real address wins; an unknown handle is the 404. */}
      <Route path="/:handle/family/:key">{(p) => <BioFamilyPage handle={p.handle} fkey={p.key} />}</Route>
      <Route path="/:handle/brands">{(p) => <BioBrandsPage handle={p.handle} />}</Route>
      {/* Their free podcast website (12 Oct 2026), and a page per episode. */}
      <Route path="/:handle/live">{(p) => <LivePage handle={p.handle} />}</Route>
      <Route path="/:handle/book/b/:token">{(p) => <BookingManage handle={p.handle} token={p.token} />}</Route>
      <Route path="/:handle/book">{(p) => <BookPage handle={p.handle} />}</Route>
      <Route path="/:handle/show">{(p) => <ShowSite handle={p.handle} />}</Route>
      <Route path="/:handle/show/:slug">{(p) => <ShowEpisode handle={p.handle} slug={p.slug} />}</Route>
      <Route path="/:handle">{(p) => <BioPublicPage handle={p.handle} />}</Route>
      <Route component={NotFound} />
    </Switch>
  );
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <AdminAuthProvider>
          <TooltipProvider>
            <Toaster />
              <Router>
                <ScrollManager />
                <AppRouter />
                <HelpChat />
              </Router>
          </TooltipProvider>
        </AdminAuthProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
}

export default App;
