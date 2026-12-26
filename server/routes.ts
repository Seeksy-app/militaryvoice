import Anthropic from "@anthropic-ai/sdk";
import { registerNewsletter } from "./newsletter.js";
import { billMonthOf } from "../shared/finance.js";
import { allowClean, registerCleanStop, saveCleanReport } from "./cleanStop.js";
import { framingForWorker, registerClipFraming } from "./clipFraming.js";
import { registerClipThumbs } from "./clipThumbs.js";
import { registerClipEdit } from "./clipEdit.js";
import express from "express";
import type { Express, Request, Response, NextFunction, RequestHandler } from "express";
import crypto from "node:crypto";
import { adminKeyOk, scriptKeyOk, sharedPasswordOk, sharedPasswordRetired, SCRIPT_ADMIN_EMAIL } from "./adminKey.js";
import multer from "multer";
import sharp from "sharp";
import { storage, db } from "./storage.js";
import { sql } from "drizzle-orm";
import { requireHuman, turnstileSiteKey } from "./turnstile.js";
import { cleanDraftBookend } from "../shared/editDraft.js";
import { cutFromClean } from "../shared/clipSource.js";
import { afterReport, afterStop, parseClean } from "./cleanRuns.js";
import { beatClean, claimCleanJob } from "./cleanJobs.js";
import { answerHelp, isHelpAgentConfigured, CHECKING, GET_BACK, RADIO_OFF_NOTE, type HelpTurn } from "./help.js";
import { registerHelpDesk, openQuestion, askerEmail, learnedForAlex, WAIT_MS, waitingHelpRow } from "./helpDesk.js";
import { registerHelpReplies, keepChatReply } from "./helpReplies.js";
import { registerHelpKb, kbFromReply, logQuestion } from "./helpKb.js";
import { OTHERS_PRIVATE_LINE } from "./answerRules.js";
import { accountFactsFor, ACCOUNT_RULES, registerAccountFactsAdmin } from "./accountFacts.js";
import { registerGuide } from "./guide.js";
import { reconcilePost } from "./postReconcile.js";
import { routineGate, noteRoutine, type DeskMode } from "./inboxDesk.js";
import { KINDS, effectiveSchedule, cardInput, caption as campaignCaption, isKind, type CampaignContext } from "./campaign.js";
import { uploadPhoto, uploadShowAsset, signedAssetUpload, listShowAssets } from "./photoStorage.js";
import {
  insertSignupSchema,
  insertReminderSchema,
  insertEventSchema,
  updateEventSchema,
  insertProfileSchema,
  INTERESTS,
  aiToolsOf,
  checkAiTools,
  shouldAskAiTools,
  pathOf,
  runItemInputSchema,
  platformInterestSchema,
  studioJoinSchema,
  isPodcaster,
  studioHeartbeatSchema,
  studioUpdateSchema,
  destinationInputSchema,
  PRESENCE_WINDOW_MS,
  ASSET_KINDS,
  type GeneratedRunItem,
  type ShowAssetRow,
  insertSponsorInquirySchema,
  type PublicEvent,
  type PublicSignup,
  type PublicPodcaster,
  type PublicSponsor,
  type PublicSettings,
  type EventRow,
  type SignupRow,
  type SocialPostRow,
  type PublicDestination,
  updateSponsorSchema,
  upsertSponsorPackageSchema,
  SPONSOR_TIERS,
  type SponsorTier,
  insertEventShowSchema,
  clipResultSchema,
  CLIP_STAGES,
  parseClipOptions,
  parseMusicMix,
  CLIP_FORMATS,
  toCleanTime,
  type EpisodeEdit,
  type VoicedPreset,
  type EpisodeMusic,
  EDIT_TRANSITIONS,
  type EditSuggest,
  type EditSuggestion,
  parseEditSuggest,
  type ClipProgress,
  type CleanResult,
  transcriptBatchSchema,
  lowerThirdInputSchema,
  sceneInputSchema,
  scenePatchSchema,
  NUDGE_KINDS,
  type NudgeKind,
  COHOST_BLOCK_MINUTES,
} from "../shared/schema.js";
import { isLiveOnlySlot, LIVE_ONLY_LABEL } from "../shared/slots.js";
import { showClock } from "../shared/showClock.js";
import { keptOutOfDirectories } from "../shared/review.js";
import { oldSpelling, sameMailbox } from "../shared/mailbox.js";
import { registerDiscoveryRoutes, probeIc } from "./discovery.js";
import { registerMce } from "./mce.js";
import { registerCreatomate } from "./creatomate.js";
import { registerGlimpse } from "./glimpse.js";
import { registerDigitalExperience, registerRadioSetup } from "./digitalExperience.js";
import { isRecorded, onAirSecOf, vodStatus, vodChangesCloseMs } from "./radioVod.js";
import { registerBooth, registerBoothCaptions } from "./booth.js";
import { registerDxBroadcast } from "./dxBroadcast.js";
import { dxEventIds, radioOff, registerRadioGate, OFF_LINE } from "./digitalExperience.js";
import { isConfigured as isInfluencersConfigured, credits, enrichHandle } from "./influencers.js";
import { deriveSocialAccounts } from "../shared/socialLinks.js";
import { buildAudienceSnapshot, readAudienceSnapshot, readPublicAudienceSnapshot, saveAudienceSnapshot, AUDIENCE_WINDOW_DAYS } from "./audience.js";
import { fromError } from "zod-validation-error";
import { z } from "zod";
import {
  isLiveKitConfigured,
  isRecordingConfigured,
  publicLiveKitUrl,
  roomName,
  startBroadcast,
  startSegmentRecording,
  stopEgressById,
  runningEgressIds,
  egressOutcome,
  studioToken,
  syncParticipantState,
  syncRoomMetadata,
  updateBroadcastTargets,
  egressIsActive,
  rooms,
  createRtmpIngress,
  deleteIngress,
  listIngressForRoom,
  webhooks,
} from "./livekit.js";
import { renderGuestCard, renderStyledCard } from "./guestCard.js";
import { renderThumbnail } from "./thumbnail.js";
import { ensureRecordingsBucket, signedRecordingUrl, signedRecordingUpload, putRecordingObject, startMultipart, signedPartUrl, completeMultipart, abortMultipart } from "./recordingStorage.js";
import {
  isYoutubeConfigured,
  consentUrl,
  exchangeCode,
  refreshAccessToken,
  myChannel,
  createBroadcast,
} from "./youtube.js";
import { buildShareCard, buildLineupCard, CARD_SIZES, type CardSize } from "./shareCard.js";
import {
  sendPrepNudge,
  sendFinalNudge,
  sendOnAirNudge,
  sendDxReminder,
  sendBookingAlert,
  sendScheduleReference,
  sendHelpRequestAlert,
  sendListenerStartingSoon,
  sendBroadcastEmail,
  resendApiGet,
  bccFor,
  copiesRiccoh,
  RICCOH_EMAIL,
} from "./email.js";
import { renderBroadcastEmail, renderConfirmationEmail, renderNudge } from "./email.js";
import { emailShell, EMAIL_BANNERS } from "./email.js";
import { slackInbound, slackNote } from "./slack.js";
import { mailGuard } from "./mailGuard.js";
import { registerMagazine, planSegments, claimSegmentCut } from "./magazine.js";
import { registerSurvey } from "./survey.js";
import { registerSms } from "./sms.js";
import { logSceneTake, registerSceneLog } from "./sceneLog.js";
import { studioForStage, stageStudios, eventForStudio, mvEventStudios, type StageStudio } from "./stageStudio.js";
import { consoleText, stageHeldKey, stageOfStudio, stageTimeUp, syncStageScenes } from "./stageConsole.js";
import { eventFor, eventPickStatus, explicitOn, featuredFallback, listMvEvents, EventPickError } from "./mvEvents.js";
import { audienceRecipients, registerPeople } from "./people.js";
import { registerDirectories, listenLinks } from "./directories.js";
import { registerListenLinks } from "./listenLinks.js";
import { registerSpotifyFollow } from "./spotifyFollow.js";
import { registerOrganizer } from "./organizer.js";
import { registerAddToEvents } from "./addToEvents.js";
import { registerProjects } from "./projects.js";
import { registerTeamDesk } from "./teamDesk.js";
import { registerAdminOverview } from "./adminOverview.js";
import { registerBioPrefill } from "./bioPrefill.js";
import { registerMagazineStats } from "./magazineStats.js";
import { registerPlatformAnalytics } from "./platformAnalytics.js";
import { registerYearInNumbers } from "./yearInNumbers.js";
import { registerFinances } from "./finances.js";
import { registerWorldLabs } from "./worldlabs.js";
import { registerSite } from "./site.js";
import { registerGtm } from "./gtm.js";
import { registerSocialImages } from "./socialImages.js";
import { accountsWithoutFacebookIfOff, dropFacebookIfOff, facebookOff, registerFacebookOff } from "./facebookOff.js";
import { registerSocialCleanup } from "./socialCleanup.js";
import { postCoverUrl, registerPostCovers } from "./postCovers.js";
import { registerSavedPosts } from "./savedPosts.js";
import { registerClipPictures, withPictures } from "./clipPictures.js";
import { viewsOf } from "./clipViews.js";
import { isClipView, layoutForView } from "../shared/clipView.js";
import { registerPromo, noteFoundingTrial, codeForCheckout, notePromoCheckout } from "./promo.js";
import { promoCheckoutExpiry } from "../shared/promoCodes.js";
import { pastDuePlan } from "./pastDue.js";
import { deliverClaimed } from "./broadcastDeliver.js";
import { socialTrial, socialBlocked } from "./socialTrial.js";
import { registerMarathonFounding } from "./marathonFounding.js";
import { registerShareLogin } from "./shareLogin.js";
import { registerRecordingIn, guestForRecording } from "./recordingIn.js";
import { registerNameFix, nameFixFor } from "./nameFix.js";
import { registerSpellings, fixesForRecording, fixLines } from "./spellings.js";
import { swapAll } from "../shared/spellings.js";
import { mailStudioRecordingOnce } from "./libraryMail.js";
import { registerBooking } from "./booking.js";
import { registerBookingTemplates } from "./bookingTemplates.js";
import { orgMemberEmails, registerOrgs } from "./orgs.js";
import { registerProspects } from "./prospects.js";
import { registerBrandsFit } from "./brandsFit.js";
import { registerMainShow } from "./mainShow.js";
import { registerDomainMove } from "./domainMove.js";
import { registerTravel } from "./travel.js";
import { registerShowFinder } from "./showFinder.js";
import { registerRequests } from "./requests.js";
import { registerPodcastIntake } from "./podcastIntake.js";
import { registerEditorSend, sendToEditors } from "./editorSend.js";
import { eventAdminEmails, eventAdminEvents, eventAdminKey, eventAdminMay } from "./eventAdmin.js";
import { registerDeviceCheck } from "./deviceCheck.js";
import { registerHealth, beat, addHealthCheck } from "./health.js";
import { registerNotices } from "./notices.js";
import { outOfCredits, setExtrasRoom } from "./creditsAlert.js";
import { registerGreenRoomChat, logWatchChat } from "./greenRoomChat.js";
import { draftReply, matchBroadcast, isKnownSender, looksAutomatic, isAutomaticMail, composeAck, firstNameFor, stripQuoted, alexSignatureHtml, threadKey } from "./inbox.js";
import { adminChat, type ChatTurn } from "./adminChat.js";
import { waitUntil } from "@vercel/functions";
import { notify, pushPublicKey, type PushMessage } from "./push.js";
import { sendConfirmationEmail, sendLoginCodeEmail, sendReminderConfirmationEmail, sendSponsorInquiryEmail, sendSponsorThanksEmail, sendPlatformInterestEmail, sendOneOffEmail, sendImportReadyEmail, buildCalendarLinks } from "./email.js";
import type { DestinationRow, SceneRow, StudioRow, StudioParticipantRow, RunItemRow, BroadcastRow, IngressRow } from "../shared/schema.js";
import { stageMetaFromStudio } from "../shared/stageMeta.js";
import { draftYoutubeDescription, chaptersFrom } from "./youtubeDraft.js";
import { registerZoom, importFetch } from "./zoom.js";
import { registerRecordingReminders } from "./recordingReminders.js";
import { registerExtensionApi } from "./extensionApi.js";
import { registerLayoutSuggest } from "./layoutSuggest.js";
import { registerLayoutDefault, getLayoutDefault } from "./layoutDefault.js";
import { registerMusic } from "./music.js";
import { registerReview } from "./review.js";
import { registerSponsorFinder } from "./sponsorFinder.js";
import { registerPodcastStats } from "./podcastStats.js";
import { registerRadioLibrary, claimRadioShowCut } from "./radioLibrary.js";
import { registerMediaCheck, claimMediaCheck } from "./mediaCheck.js";
import { claimTracksJob, forgetCameras, onTracksEgressEnded, onTracksJoin, reconcileTracks, registerRecordingTracks, trackedRecordingIds } from "./recordingTracks.js";
import { voicedGuest } from "./voicedGuest.js";
import { registerHosting, publishShowDrafts, keepUploadedArt, showEpisodesBySlug, useRecordingForDraft, startEpisodeFromRecording, listHostEpisodes, claimEpisodeAudio, claimEpisodeBookends, claimEpisodeStill, claimEpisodeVideo, podcastYouTubeAt, episodesTakeEdit, libraryVideoFor, bookendedIds, voicedProduction } from "./hosting.js";
import { registerIntroOutro, INTRO_OUTRO_VOICES, handBookends } from "./introOutro.js";
import { DEFAULT_INTRO, fillIntro, introProblem } from "../shared/introLine.js";
import { claimVoicedSwap, registerEpisodeVoiced } from "./episodeVoiced.js";
// The worker's own intro writer and spelling, so the editor's preview says exactly what the saved episode will (22 Dec 2026).
import { writeIntroLine, spoken, type VoicedBookends } from "../agent/voicedIntro.js";
import { decideAdvance } from "../shared/showClock.js";
import type { StageThanks } from "../shared/stageMeta.js";
import { HELP_PAGES, SITE } from "../shared/siteMeta.js";
import { registerAgentFiles } from "./agentFiles.js";
import { registerBioPage, registerBioAgent, claimLivingSqueeze, subscribersFor, publishedBioUrl } from "./bioPage.js";
import { registerGuests, guestByToken, markGuestJoined, publicGuestsFor } from "./guests.js";
import { registerGuestInvites, takeAnsweredInvite } from "./guestInvites.js";
import { registerConnectorOAuth } from "./connector/oauth.js";
import { registerConnectorMcp } from "./connector/mcp.js";
import { registerGuestBrief } from "./guestBrief.js";
import { registerLive } from "./live/routes.js";
import { registerMvEvents } from "./mvEvents.js";
import { recordingShow } from "./hostShows.js";
import { registerCaptures, onCaptureWebhook } from "./captures.js";
import { registerStreamIn, onStreamInWebhook, streamInSkipsClips } from "./streamIn.js";
import { registerIngest } from "./ingestEngine.js";
import { registerRadioStreamIn, onRadioFeedWebhook } from "./radioStreamIn.js";
import { registerMail } from "./mail.js";
import { registerAutomations } from "./automations.js";
import { registerTrash, toTrash } from "./trash.js";
import { registerMyStudio } from "./myStudio.js";
import { registerStarters } from "./starters.js";
import { captionedRecordingIds, registerLiveCaptions, youtubeCaptionTrack } from "./liveCaptions.js";
import { registerCreatorTravel } from "./creatorTravel.js";
import { registerCreatorHotels } from "./creatorHotels.js";
import { isCompPlan, nextCreditsAt, registerPostifyCredits } from "./postifyCredits.js";
import { getYoutubeKey, registerYoutubeKey, setYoutubeKey, YOUTUBE_OAUTH, YOUTUBE_RTMP } from "./youtubeKey.js";
import { linkedinHealth, registerLinkedin } from "./linkedin.js";
import { registerLivePage } from "./livePage.js";
import { registerShowLogo, cornerLogoOf, recordingShowArt, showCoverOf } from "./showLogo.js";
import { registerShortcuts } from "./shortcuts.js";
import { registerRoomKit, marksFor, withCredits } from "./roomKit.js";
import { registerFreesoundImport } from "./studioLibrary.js";
import { registerRadioVoice } from "./radioVoice.js";
import { registerNudges, fireNudgeFor } from "./nudges.js";
import { registerCreatorCampaigns } from "./creatorCampaigns.js";
import { registerContactProfile } from "./contactProfile.js";
import { registerShowMove } from "./showMove.js";
import { registerAskShow, claimTranscript, followSourcePreview, setFollowSource } from "./askShow.js";
import { createTokenCheckout, readPaidSession, verifyWebhook, webhookProblem, paidFromEvent, stripeReady, createPlanCheckout, readPlanSession, planStateFrom, createProductionSubscription, readSessionMeta, readSubscription, reportExtraCredits, billingPortal, createAddonCheckout, readAddonSession, addonStateFrom, bundledAddonStatesFrom, readPlanSessionAddons, ensureExtraItem, setProductionEndsWithPro, type PlanState, type AddonState } from "./stripe.js";
import { postableTitle } from "../shared/episodeTitle.js";
import { foundingOpen, episodeCredits, SHORT_VIDEO_SEC, planOf, PLANS, ADDONS, DEFAULT_OVERAGE_CAP_CENTS, OVERAGE_CAP_CHOICES, type PlanKey, type AddonKey } from "../shared/tokens.js";
import { setSessionCookie, clearSessionCookie, requireHostSession, getSessionEmail, getSession, setAdminCookie, clearAdminCookie, getAdminEmail } from "./session.js";
import {
  publishPhoto,
  cancelScheduledPost,
  isUploadPostConfigured,
  ensureUploadPostProfile,
  createConnectUrl,
  fetchConnectedAccounts,
  uploadPostProfileExists,
  isProfileGoneError,
  profileGone,
  RECONNECT_MESSAGE,
  enrichWithFollowers,
  withLinkedinPage,
  linkedinPages,
  setLinkedinPage,
  parseSocialAccounts,
  publishVideo,
  editScheduledPost,
  queueSettings,
  saveQueueSettings,
  queuePreview,
  postHistory,
  listScheduledPosts,
  totalImpressions,
  postAnalytics,
  type PublishResult,
} from "./uploadPost.js";
import type { HostPostRow, PostResult, PostMetrics } from "../shared/schema.js";
import { PLATFORM_AAR, SI_PRODUCER_EVENT_AAR, STAGE_MANAGER_EVENT_AAR, MARATHON_EVENT_ID, aarTemplate } from "../shared/aar.js";
import { SITE_ORIGIN } from "./origins.js";

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 }, // 10MB raw upload cap, before enhancement/compression
  fileFilter: (_req, file, cb) => {
    if (!file.mimetype.startsWith("image/")) {
      cb(new Error("Please upload an image file."));
      return;
    }
    cb(null, true);
  },
});

// "Enhance" a submitted photo: normalize exposure/contrast, sharpen slightly,
// crop to a consistent square, re-encode as a reasonably sized JPEG, and store
// it in Supabase Storage so it survives across serverless invocations.
/**
 * Two copies: the square one the site uses, and the one print will need.
 *
 * This used to keep only a 720x720 centre crop and throw the upload away —
 * which is 2.4 inches at 300dpi, so a printed page could never show anybody
 * larger than a postage stamp, and the original was already gone by the time
 * anyone noticed. The web copy is unchanged; the original is kept beside it,
 * uncropped, bounded at 2400px so a phone photo does not cost 12MB of storage.
 *
 * Uncropped matters as much as the resolution. "attention" crops to a face,
 * which is right for a circular avatar and wrong for a magazine page where the
 * designer wants the shoulders and the room.
 */
// ---- Headshot links ---------------------------------------------------------
// Signed with SESSION_SECRET rather than stored, so there is no table to keep
// and no row to leak. Rotating the secret invalidates every outstanding link
// at once, which is the only revocation this needs.

function headshotSecret(): string {
  return process.env.SESSION_SECRET ?? "";
}

/** The token that stands in for one podcaster's email. */
export function headshotToken(email: string): string {
  const body = Buffer.from(email.trim().toLowerCase()).toString("base64url");
  const sig = crypto.createHmac("sha256", headshotSecret()).update(body).digest("base64url").slice(0, 24);
  return `${body}.${sig}`;
}

function emailFromToken(token: string): string | null {
  if (!headshotSecret()) return null;
  const [body, sig] = String(token ?? "").split(".");
  if (!body || !sig) return null;
  const want = crypto.createHmac("sha256", headshotSecret()).update(body).digest("base64url").slice(0, 24);
  // Fixed-length compare: both are 24 base64url characters by construction.
  if (sig.length !== want.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(want))) return null;
  try {
    return Buffer.from(body, "base64url").toString("utf8").toLowerCase();
  } catch {
    return null;
  }
}

async function enhanceAndSavePhoto(buffer: Buffer): Promise<{ url: string; originalUrl: string }> {
  const stem = `${Date.now()}-${crypto.randomBytes(6).toString("hex")}`;
  const upright = await sharp(buffer).rotate().toBuffer();

  // 1600 a side, not 720: the same square goes on the stage behind a host
  // and on a TV, where 720 was soft. A small upload is not stretched.
  const web = await sharp(upright)
    .resize(1600, 1600, { fit: "cover", position: "attention", withoutEnlargement: true })
    .normalize() // auto-level contrast
    .sharpen()
    .jpeg({ quality: 88 })
    .toBuffer();

  const url = await uploadPhoto(`${stem}.jpg`, web);

  let originalUrl = "";
  try {
    const full = await sharp(upright)
      .resize(2400, 2400, { fit: "inside", withoutEnlargement: true })
      .jpeg({ quality: 92 })
      .toBuffer();
    originalUrl = await uploadPhoto(`${stem}-print.jpg`, full);
  } catch (err) {
    // The web copy is what the site needs; losing the print copy should not
    // fail somebody's signup. It is recoverable by re-uploading.
    console.warn("Could not keep a print-resolution copy:", (err as Error).message);
  }
  return { url, originalUrl };
}

function toPublicEvent(event: EventRow): PublicEvent {
  const { adminPassword, ownerEmail, category, program, ...rest } = event;
  // Where people join an online event goes to who registered, unless nobody signs up (24 Nov).
  return { ...rest, joinUrl: event.signupMode === "none" ? event.joinUrl : "" };
}

/**
 * Resolve an event for a member of the public.
 *
 * Hiding an event has to mean hiding it, not leaving it on an unlisted URL:
 * every public path goes through here, so switching one off takes its landing
 * page, its agenda, its schedule and its watch page with it. Admin paths use
 * `getEventBySlug`/`getEventById` directly and still see everything.
 */
async function publicEvent(slug?: string): Promise<EventRow | undefined> {
  // A named event either exists publicly or it doesn't.
  if (slug) {
    const named = await storage.getEventBySlug(slug);
    return named?.visible ? named : undefined;
  }
  const featured = await storage.getFeaturedEvent();
  if (featured?.visible) return featured;
  // The front door, with the featured event hidden. This used to return
  // nothing, which took the homepage, the agenda and the watch page down
  // together — and that is far worse than showing a different event. Whatever
  // else is public stands in until somebody fixes the flag.
  const [standIn] = (await storage.listEvents()).filter((e) => e.visible);
  return standIn;
}

// Public read endpoints are safe to serve from Vercel's CDN for a few seconds:
// the homepage fires several in parallel and a cold instance costs ~2s each.
// Writers invalidate client-side; a 10s window is invisible to visitors.
/** Live studio state — never cache, at any layer. */
function noStore(res: Response): void {
  res.setHeader("Cache-Control", "no-store, max-age=0");
  res.setHeader("Vercel-CDN-Cache-Control", "no-store");
  res.setHeader("CDN-Cache-Control", "no-store");
}

function publicCache(res: Response, seconds = 15): void {
  // Split the two caches deliberately:
  //  - Browsers must revalidate every time, so a visitor never sees a stale
  //    lineup (or, worse, a day-old copy from stale-while-revalidate).
  //  - Vercel's edge holds it for `seconds` and refreshes in the background,
  //    which is what actually keeps cold starts off the critical path.
  res.setHeader("Cache-Control", "public, max-age=0, must-revalidate");
  res.setHeader("Vercel-CDN-Cache-Control", `max-age=${seconds}, stale-while-revalidate=600`);
  res.setHeader("CDN-Cache-Control", `max-age=${seconds}`);
}

function toPublicSignup(s: Awaited<ReturnType<typeof storage.listSignups>>[number]): PublicSignup {
  return {
    id: s.id,
    eventId: s.eventId,
    slotIndex: s.slotIndex,
    slotSpan: s.slotSpan,
    podcastName: s.podcastName,
    hostName: s.hostName,
    photoUrl: s.photoUrl,
    numPeople: s.numPeople,
    hasVideoIntro: s.hasVideoIntro,
    hasVideoOutro: s.hasVideoOutro,
    hasSlides: s.hasSlides,
    hasImages: s.hasImages,
    needsInterviewer: s.needsInterviewer,
    socialLinks: s.socialLinks,
    rssUrl: s.rssUrl,
    youtubeUrl: s.youtubeUrl,
    socialAccounts: s.socialAccounts,
    showFormat: s.showFormat,
    branch: s.branch,
    serviceStatus: s.serviceStatus,
    status: s.status,
  };
}

/**
 * Attach the second person on a show, where there is one.
 *
 * A co-host is stored as an address; the card needs a name and a face, and
 * those live on the profile. One lookup per co-hosted show, which is a
 * handful, not one per row.
 */
/** Which company backs which show, by signup id. */
/** "34:28" from seconds; "1:17:18" past an hour. */
function fmtRun(secs: number): string {
  const h = Math.floor(secs / 3600), m = Math.floor((secs % 3600) / 60), s = secs % 60;
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}` : `${m}:${String(s).padStart(2, "0")}`;
}
/** The measured length of a library file behind a media link, in seconds; 0 when unknown. */
async function mediaSecondsFor(mediaUrl: string): Promise<number> {
  const m = /\/api\/studio\/media\/(\d+)/.exec(mediaUrl || "");
  if (!m) return 0;
  const asset = await storage.getAsset(Number(m[1]));
  return asset?.durationSeconds ?? 0;
}

async function sponsorsBySignup(eventId: number): Promise<Map<number, { id: number; name: string; logoUrl: string; url: string; readLine: string }>> {
  const out = new Map<number, { id: number; name: string; logoUrl: string; url: string; readLine: string }>();
  const rows = await storage.listShowSponsors(eventId);
  if (rows.length === 0) return out;
  const companies = await storage.listSponsors(false, [eventId, 0]);
  for (const r of rows) {
    if (r.signupId == null) continue;
    const c = companies.find((x) => x.id === r.sponsorId);
    if (c) out.set(r.signupId, { id: c.id, name: c.name, logoUrl: c.logoUrl, url: c.url, readLine: r.readLine });
  }
  return out;
}

async function withCoHosts(rows: PublicSignup[], all: { coHostEmail: string; id: number }[]): Promise<PublicSignup[]> {
  const byId = new Map(all.map((s) => [s.id, s.coHostEmail?.trim().toLowerCase() ?? ""]));
  // Their guests too, for the faces on the card.
  const guests = await publicGuestsFor(rows.map((r) => r.id)).catch(() => new Map());
  rows = rows.map((r) => (guests.get(r.id) ? { ...r, guests: guests.get(r.id) } : r));
  return Promise.all(rows.map(async (r) => {
    const email = byId.get(r.id);
    if (!email) return r;
    const prof = await storage.getProfileByEmail(email);
    return prof
      ? {
          ...r,
          coHost: {
            hostName: prof.hostName,
            photoUrl: prof.photoUrl,
            podcastName: prof.podcastName,
            socialLinks: prof.socialLinks,
            rssUrl: prof.rssUrl,
            youtubeUrl: prof.youtubeUrl,
            socialAccounts: prof.socialAccounts ?? "",
          },
        }
      : r;
  }));
}

/** A booking's block on the clock: `span` slots in a row (an hour on a 30-minute schedule is 2). */
function slotWindow(event: EventRow, slotIndex: number, span = 1): { start: Date; end: Date } {
  const start = new Date(new Date(event.startAtUtc).getTime() + slotIndex * event.slotMinutes * 60000);
  return { start, end: new Date(start.getTime() + Math.max(1, span) * event.slotMinutes * 60000) };
}

/** When they're actually on: the block less its buffer. A longer booking gains its extra slots' full length. */
function onAirFor(event: EventRow, slotIndex: number, span = 1): { start: Date; end: Date } {
  const { start } = slotWindow(event, slotIndex);
  return onAirWindowServer(start, event.onAirMinutes + (Math.max(1, span) - 1) * event.slotMinutes, event.bufferMinutes, event.bufferPosition);
}

/** Where an event's schedule lives: MilitaryVoices Radio has its own page; the rest use the agenda. */
function schedulePath(event: EventRow): string {
  return event.slug.startsWith("digital-experience") ? "/radio" : "/agenda";
}

function calendarLinksFor(signup: { id: number; podcastName: string; hostName: string; slotIndex: number; slotSpan?: number }, event: EventRow, origin: string) {
  const { start, end } = slotWindow(event, signup.slotIndex, signup.slotSpan ?? 1);
  return buildCalendarLinks({
    title: `${signup.podcastName} — ${event.name.trim()}`,
    details: `${signup.hostName} is live on ${/^militaryvoices/i.test(event.name.trim()) ? "the" : "the MilitaryVoices.io"} ${event.name.trim()}. Schedule: ${origin}${schedulePath(event)}`,
    start,
    end,
    icsUrl: `${origin}/api/signups/${signup.id}/calendar.ics`,
    location: `${origin}${schedulePath(event)}`,
  });
}


export interface LatestEpisode {
  title: string;
  audioUrl: string;
  pubDate: string;
  durationLabel: string;
}

function decodeXmlEntities(v: string): string {
  return v
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&amp;/g, "&")
    .trim();
}

/** iTunes duration is either seconds ("3007") or "HH:MM:SS" — normalise both. */
function formatDuration(raw: string): string {
  if (!raw) return "";
  if (raw.includes(":")) return raw;
  const total = Number(raw);
  if (!Number.isFinite(total) || total <= 0) return "";
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const sec = Math.floor(total % 60);
  return h > 0
    ? `${h}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}`
    : `${m}:${String(sec).padStart(2, "0")}`;
}

/** Pull the newest <item> that carries a playable enclosure. */
function parseLatestEpisode(xml: string): LatestEpisode | null {
  const items = xml.split(/<item[\s>]/i).slice(1);
  for (const raw of items) {
    const item = raw.split(/<\/item>/i)[0];
    const enclosure = item.match(/<enclosure\b[^>]*\burl\s*=\s*["']([^"']+)["'][^>]*>/i);
    const audioUrl = enclosure?.[1];
    if (!audioUrl || !/^https?:\/\//i.test(audioUrl)) continue;
    const title = item.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? "Latest episode";
    const pubDate = item.match(/<pubDate[^>]*>([\s\S]*?)<\/pubDate>/i)?.[1] ?? "";
    const duration = item.match(/<itunes:duration[^>]*>([\s\S]*?)<\/itunes:duration>/i)?.[1] ?? "";
    return {
      title: decodeXmlEntities(title).slice(0, 200),
      audioUrl,
      pubDate: decodeXmlEntities(pubDate),
      durationLabel: formatDuration(decodeXmlEntities(duration)),
    };
  }
  return null;
}


/**
 * Podcasters routinely paste the Apple Podcasts page instead of their feed.
 * Apple's public lookup API turns that into the real RSS URL; anything else is
 * used as-is.
 */
async function resolveFeedUrl(raw: string): Promise<string | null> {
  const appleId = raw.match(/podcasts\.apple\.com\/.*\/id(\d+)/i)?.[1];
  if (!appleId) return raw;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6000);
    const res = await fetch(`https://itunes.apple.com/lookup?id=${appleId}&entity=podcast`, { signal: controller.signal });
    clearTimeout(timer);
    if (!res.ok) return null;
    const data = (await res.json()) as { results?: { feedUrl?: string }[] };
    const feed = data.results?.[0]?.feedUrl;
    return feed && /^https?:\/\//i.test(feed) ? feed : null;
  } catch (err) {
    console.error("Apple Podcasts lookup failed:", err);
    return null;
  }
}

/** "America/New_York" → "EDT" for the date in question. Falls back to the id. */
function zoneAbbrev(date: Date, timeZone: string): string {
  try {
    return (
      new Intl.DateTimeFormat("en-US", { timeZone, timeZoneName: "short" })
        .formatToParts(date)
        .find((p) => p.type === "timeZoneName")?.value ?? timeZone
    );
  } catch {
    return timeZone;
  }
}

// ICS timestamp format: YYYYMMDDTHHMMSSZ
function toIcsUtcStamp(date: Date): string {
  return date.toISOString().replace(/[-:]/g, "").split(".")[0] + "Z";
}

function formatTimeInZone(date: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("en-US", { timeZone, hour: "numeric", minute: "2-digit", hour12: true }).format(date);
}

function formatDateTimeInZone(date: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone,
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).format(date);
}

/** Mirrors client/src/lib/schedule.ts onAirWindow() for use in the server (emails, ICS). */
function onAirWindowServer(
  blockStart: Date,
  onAirMinutes: number,
  bufferMinutes: number,
  bufferPosition: string
): { start: Date; end: Date } {
  if (bufferPosition === "before") {
    const start = new Date(blockStart.getTime() + bufferMinutes * 60000);
    return { start, end: new Date(start.getTime() + onAirMinutes * 60000) };
  }
  // Half the buffer each side: the station's intro before them and its outro after.
  if (bufferPosition === "both") {
    const start = new Date(blockStart.getTime() + (bufferMinutes / 2) * 60000);
    return { start, end: new Date(start.getTime() + onAirMinutes * 60000) };
  }
  return { start: blockStart, end: new Date(blockStart.getTime() + onAirMinutes * 60000) };
}

function icsEscape(text: string): string {
  return text.replace(/\\/g, "\\\\").replace(/,/g, "\\,").replace(/;/g, "\\;").replace(/\n/g, "\\n");
}

/**
 * Studio hosts: given one event's studio console and nothing else in admin.
 * Per event, assigned by whoever runs that event (Riccoh for the marathon),
 * so a studio host on one event is nobody on the next. Kept as a setting per
 * event: studio_host_emails:<eventId>.
 */
const studioHostKey = (eventId: number) => `studio_host_emails:${eventId}`;
async function studioHostEmails(eventId: number): Promise<string[]> {
  const listed = ((await storage.getSetting(studioHostKey(eventId))) ?? "").split(/[,\s]+/).map((e) => e.trim().toLowerCase()).filter((e) => e.includes("@"));
  // An event planner runs the studio for their own event once we've approved it.
  const ev = await storage.getEventById(eventId);
  const owner = ev?.review === "approved" ? ev.ownerEmail.trim().toLowerCase() : "";
  // …and so does everyone on the organizer's team.
  const team = ev?.review === "approved" ? await orgMemberEmails(ev.orgId) : [];
  return Array.from(new Set([...listed, ...(owner ? [owner] : []), ...team]));
}
/** The events this signed-in person is a studio host on. */
async function studioHostEvents(email: string): Promise<number[]> {
  const e = email.trim().toLowerCase();
  if (!e) return [];
  const out: number[] = [];
  for (const ev of await storage.listEvents()) if ((await studioHostEmails(ev.id)).includes(e)) out.push(ev.id);
  return out;
}
async function studioHostEmail(req: Request): Promise<{ email: string; events: number[] } | null> {
  const email = (getSessionEmail(req) ?? "").trim().toLowerCase();
  if (!email) return null;
  const events = await studioHostEvents(email);
  return events.length ? { email, events } : null;
}
/**
 * What the studio console calls, and only that. Reading the lineup and the
 * recordings list is allowed; changing them is not. Deleting a whole studio
 * and connecting or removing YouTube accounts stay with the admins.
 */
const STUDIO_HOST_PATHS = /^\/api\/admin\/(studio|studios|scenes|run-of-show|media|destinations|ingress|lower-thirds|standby-build)(\/|$)/;
const STUDIO_HOST_READS = /^\/api\/admin\/(signups|recordings|cohost-slots)(\/|$)/;
/**
 * A studio host reaches the studios of their own events and nothing of anyone else's. The routes that take a row by its number
 * (a scene, a destination with its stream key, a lower third…) are checked here against the event the row belongs to; for a host
 * whose events are all personal studios (every member's own), a list that would default to the Marathon (the signups, the
 * recordings) must name one of their own.
 */
const SCOPED_TABLES: Record<string, string> = { scenes: "scenes", media: "show_assets", destinations: "destinations", "lower-thirds": "lower_thirds", "run-of-show": "run_of_show", ingress: "ingresses", "studio/participants": "studio_participants", "studio/presentations": "presentations", studios: "studios" };
export async function studioHostScopeOk(req: Request, events: number[]): Promise<boolean> {
  const byId = /^\/api\/admin\/(scenes|media|destinations|lower-thirds|run-of-show|ingress|studio\/participants|studio\/presentations|studios)\/(\d+)(\/|$)/.exec(req.path);
  if (byId) {
    const table = SCOPED_TABLES[byId[1]];
    const r = (await db.execute(sql.raw(`select to_jsonb(t) as j from ${table} t where id = ${Number(byId[2])}`))) as unknown as { rows?: { j: Record<string, unknown> }[] } & { j: Record<string, unknown> }[];
    const row = ((r.rows ?? r) as { j: Record<string, unknown> }[])[0]?.j;
    if (!row) return true; // nothing there: the route answers "not found" itself
    let eventId = Number(row.event_id ?? 0);
    if (!eventId && row.studio_id) eventId = (await storage.getStudioById(Number(row.studio_id)))?.eventId ?? 0;
    return events.includes(eventId);
  }
  const personal = (await Promise.all(events.map(async (id) => (await storage.getEventById(id))?.occasion === "Personal studio"))).every(Boolean);
  if (!personal) return true;
  // Anything that names an event or a studio must name their own.
  const named = [req.query.eventId, req.body?.eventId].map(Number).filter((n) => Number.isFinite(n) && n > 0);
  if (named.some((id) => !events.includes(id))) return false;
  const studioNamed = [req.query.studioId, req.body?.studioId].map(Number).filter((n) => Number.isFinite(n) && n > 0);
  for (const id of studioNamed) { const st = await storage.getStudioById(id); if (!st || !events.includes(st.eventId)) return false; }
  // A list that would otherwise cover everyone's.
  if (req.method === "GET" && /^\/api\/admin\/(signups|recordings|cohost-slots)(\/|$)/.test(req.path) && !named.length) return false;
  // Reaching past the studio: the house's YouTube channels, every studio on the platform, the Marathon's standby build.
  if (/^\/api\/admin\/(studio\/youtube|studio\/youtube-channels|standby-build)(\/|$)/.test(req.path)) return false;
  if (/^\/api\/admin\/studios(\/|$)/.test(req.path) && (req.method !== "GET" || String(req.query.all ?? "") === "1")) return false;
  if (req.method !== "GET" && /^\/api\/admin\/scenes\/lock$/.test(req.path)) return false;
  return true;
}

/** For a member's personal studio, a request that does not name an event is about their own (the routes default to the Marathon). */
function pinToOwnEvent(req: Request, eventId: number): void {
  const q = { ...(req.query as Record<string, unknown>) };
  if (!q.eventId) q.eventId = String(eventId);
  Object.defineProperty(req, "query", { value: q, writable: true, configurable: true, enumerable: true });
}
function studioHostMay(req: Request): boolean {
  const path = req.path;
  if (req.method === "DELETE" && /^\/api\/admin\/studios\//.test(path)) return false;
  if (STUDIO_HOST_PATHS.test(path)) return true;
  return req.method === "GET" && STUDIO_HOST_READS.test(path);
}

async function requireAdmin(req: Request, res: Response, next: NextFunction) {
  // The members' studio page (/studio/control) runs as the member signed in there. An admin sign-in left in the same browser by another address
  // must not turn it into the Marathon's admin studio (its scenes, library and people): the admin's own studio is /admin/studio.
  const memberAddr = (getSessionEmail(req) ?? "").trim().toLowerCase();
  const adminAddr = getAdminEmail(req);
  const fromMemberStudio = /^https?:\/\/[^/]+\/studio\/control(\/|\?|#|$)/i.test(String(req.get("referer") ?? ""));
  const leftoverAdmin = fromMemberStudio && !!memberAddr && !!adminAddr && memberAddr !== adminAddr.trim().toLowerCase();
  // Sending an approved reply with no browser (Andrew, 22 Nov: "let's do it where everything's automatic. It still needs
  // to be approved, but otherwise, you guys can send it without any browser"): ADMIN_SEND_KEY in x-admin-send-key opens
  // exactly one thing, POST /api/admin/inbound/:id/reply, as the team from hello@. Nothing else, not even a read.
  // The route adds the rest: Andrew's go quoted, one send per message, 20 a day, and a Slack line for each.
  const sendKey = process.env.ADMIN_SEND_KEY ?? "";
  const givenSend = String(req.get("x-admin-send-key") ?? "");
  if (givenSend && sendKey.length >= 32) {
    const ok = givenSend.length === sendKey.length && crypto.timingSafeEqual(Buffer.from(givenSend), Buffer.from(sendKey));
    // The VPS Inbox desk (18 Dec) also holds a message for Andrew and checks in; neither sends (server/inboxDesk.ts).
    if (ok && req.method === "POST" && /^\/api\/admin\/(inbound\/\d+\/(reply|hold)|desk\/heartbeat)$/.test(req.path)) {
      (req as any).adminEmail = "claude-send@militaryvoices.ai";
      (req as any).viaSendKey = true;
      next();
      return;
    }
    res.status(403).json({ message: ok ? "The send key only replies to, or holds, an inbound message." : "Admins only." });
    return;
  }
  // The always-on Claude sessions on the Alex VPS (Andrew, 21 Nov: "Yes, set it up"): ADMIN_READ_KEY in
  // x-admin-read-key opens admin READS only. Never a write, and never shared logins, the people export or
  // finances. The key is made and kept on the VPS (mode 600) and in Vercel; no session ever prints it.
  const readKey = process.env.ADMIN_READ_KEY ?? "";
  const givenKey = String(req.get("x-admin-read-key") ?? "");
  if (givenKey && readKey.length >= 32) {
    const ok = givenKey.length === readKey.length && crypto.timingSafeEqual(Buffer.from(givenKey), Buffer.from(readKey));
    const read = req.method === "GET" || req.method === "HEAD";
    const kept = /^\/api\/admin\/(share-logins?|recordings-in|export\.csv|finance-[\w-]+|production-costs)(\/|$)/.test(req.path);
    if (ok && read && !kept) { (req as any).adminEmail = "claude-vps@militaryvoices.ai"; next(); return; }
    res.status(403).json({ message: ok ? "The read key only opens admin reads." : "Admins only." });
    return;
  }
  // Our own scripts (no browser): ADMIN_SCRIPT_KEY in x-admin-script-key is full admin. It replaces the shared
  // event password, which stops counting the moment the key is set (server/adminKey.ts).
  if (scriptKeyOk(req)) {
    (req as any).adminEmail = SCRIPT_ADMIN_EMAIL;
    next();
    return;
  }
  // Preferred: a signed admin session from the email-code sign-in.
  const sessionEmail = leftoverAdmin ? null : adminAddr;
  if (sessionEmail && (await storage.isAdminEmail(sessionEmail))) {
    // Full admin except Finances and accounting, for the team members set up that way.
    if (/^\/api\/admin\/(finance-[\w-]+|production-costs)(\/|$)/.test(req.path) && (await storage.adminNoFinance(sessionEmail))) {
      res.status(403).json({ message: "Finances aren't part of your access." });
      return;
    }
    (req as any).adminEmail = sessionEmail;
    next();
    return;
  }
  // An event admin (Riccoh): signed in to admin, but only inside their own event.
  const adminOf = sessionEmail ? await eventAdminEvents(sessionEmail) : [];
  if (adminOf.length) {
    const featuredId = (await storage.getFeaturedEvent()).id;
    if (eventAdminMay({ method: req.method, path: req.path, query: req.query as Record<string, unknown>, body: req.body, events: adminOf, featuredId })) {
      (req as any).adminEmail = sessionEmail;
      (req as any).eventAdmin = true;
      (req as any).studioHostEvents = adminOf;
      next();
      return;
    }
    res.status(403).json({ message: "That's outside your event." });
    return;
  }
  // A studio host (Amy, Enrique): signed in as themselves, admin inside the
  // studio and nowhere else. Scenes, video, people, going live; not the CRM,
  // money or settings.
  const studioHost = await studioHostEmail(req);
  if (studioHost && studioHostMay(req)) {
    if (!(await studioHostScopeOk(req, studioHost.events))) {
      res.status(403).json({ message: "That isn't part of your studio." });
      return;
    }
    // A host whose events are all personal studios: pin the request to their own, and remember it for the handlers that list everything.
    if ((await Promise.all(studioHost.events.map(async (id) => (await storage.getEventById(id))?.occasion === "Personal studio"))).every(Boolean)) {
      pinToOwnEvent(req, studioHost.events[0]);
      (req as any).personalStudio = studioHost.events[0];
    }
    (req as any).adminEmail = studioHost.email;
    (req as any).studioHost = true;
    (req as any).studioHostEvents = studioHost.events;
    next();
    return;
  }
  // Fallback: the legacy shared password, header only, until ADMIN_SCRIPT_KEY is set (then it is retired).
  if (await sharedPasswordOk(req.header("x-admin-password"))) {
    next();
    return;
  }
  res.status(401).json({ message: "Sign in to the admin dashboard." });
}

/**
 * Who a broadcast actually goes to.
 *
 * This used to live in two places — the scheduled-send sweeper and the
 * send-now route — which is how `not-signed-up` would have ended up working in
 * one and silently missing from the other. One reader, both callers.
 */
/** The address the event's own ceremony slots are booked under, and house assets are stored under. A stored key, so
 *  it keeps the old spelling (rows already carry it); never sent or shown. Compare with isHouse, which takes either. */
const HOUSE_EMAIL = "hello@militaryvoice.ai";
const isHouse = (email: string | null | undefined) => sameMailbox(email, HOUSE_EMAIL);

/**
 * When a booking is on air, written for the person who booked it.
 *
 * In their own time zone where they gave us one, and always with the zone
 * named — "2:00 PM" means two different hours to a host in San Diego and one
 * in Norfolk, and a slot time that is wrong by three hours is worse than no
 * slot time at all.
 */
async function slotTimeLabel(
  ev: { startAtUtc: string; slotMinutes: number },
  slotIndex: number,
  timezone?: string | null,
): Promise<string> {
  const start = Date.parse(ev.startAtUtc);
  if (!Number.isFinite(start)) return "";
  const at = new Date(start + slotIndex * ev.slotMinutes * 60000);
  const zone = (timezone || "").trim() || "America/New_York";
  try {
    return new Intl.DateTimeFormat("en-US", {
      weekday: "long", month: "long", day: "numeric",
      hour: "numeric", minute: "2-digit", timeZoneName: "short", timeZone: zone,
    }).format(at);
  } catch {
    return new Intl.DateTimeFormat("en-US", {
      weekday: "long", month: "long", day: "numeric",
      hour: "numeric", minute: "2-digit", timeZoneName: "short", timeZone: "America/New_York",
    }).format(at);
  }
}

/** One booking's air time, by the address that holds it. */
async function slotLabelForEmail(eventId: number | null | undefined, email: string): Promise<string> {
  if (!eventId) return "";
  const ev = await storage.getEventById(eventId);
  if (!ev) return "";
  const key = email.trim().toLowerCase();
  const booking = (await storage.listSignups(eventId)).find(
    (x) => x.status !== "cancelled" && x.email.trim().toLowerCase() === key,
  );
  return booking ? slotTimeLabel(ev, booking.slotIndex, booking.timezone) : "";
}

async function resolveBroadcastRecipients(
  broadcast: BroadcastRow,
): Promise<{ email: string; firstName: string; slotLabel?: string }[]> {
  const deduped = new Map<string, { email: string; firstName: string; slotLabel?: string }>();
  const seg = broadcast.segment;

  // The CRM's audiences ("aud:members", "aud:pro"…) and hand-picked people
  // ("aud:pick:a@x|b@y"), on the platform or one event. Unsubscribed people
  // are left out inside.
  if (seg.startsWith("aud:")) return audienceRecipients(seg.slice(4), broadcast.eventId ?? null);

  if (seg === "signups" || seg === "all") {
    if (broadcast.eventId) {
      // Straight from the bookings rather than the contact list, because the
      // slot index and the host's time zone only exist here.
      const ev = await storage.getEventById(broadcast.eventId);
      const rows = await storage.listSignups(broadcast.eventId);
      for (const r of await storage.listSignupContactsForEvent(broadcast.eventId)) {
        const key = r.email.toLowerCase();
        const booking = rows.find((x) => x.status !== "cancelled" && x.email.trim().toLowerCase() === key);
        const slotLabel = ev && booking ? await slotTimeLabel(ev, booking.slotIndex, booking.timezone) : "";
        deduped.set(key, { ...r, slotLabel });
      }
    }
  }
  if (seg === "contacts" || seg === "all") {
    for (const r of await storage.listActiveContactEmails()) deduped.set(r.email.toLowerCase(), r);
  }

  // Everyone on the list who hasn't taken a slot yet. The whole point of this
  // one is that it must never reach someone who already signed up — being
  // asked to join after you already have reads as nobody paying attention —
  // so the exclusion is applied last, after every other rule has added.
  if (seg === "not-signed-up") {
    for (const r of await storage.listActiveContactEmails()) deduped.set(r.email.toLowerCase(), r);
    if (broadcast.eventId) {
      for (const r of await storage.listSignupContactsForEvent(broadcast.eventId)) {
        deduped.delete(r.email.toLowerCase());
      }
    }
  }

  // The shows we cannot count.
  //
  // A sponsor's first question is who they are reaching, and a podcaster who
  // never pasted a link is simply absent from that number — not because their
  // audience is small, but because we have nothing to look up. This segment is
  // the chase list, and it empties itself: the moment a link comes in and gets
  // enriched, they drop out of it, so the same email can be sent again later
  // without landing on anyone who already did what it asked.
  if (seg === "no-audience-link" && broadcast.eventId) {
    const counted = new Set(
      (await storage.listSocialMetrics())
        .filter((m) => !m.error && m.followers > 0)
        .map((m) => m.email.trim().toLowerCase()),
    );
    const signups = await storage.listSignups(broadcast.eventId);
    const connected = new Set(
      signups
        .filter((sg) => String(sg.socialAccounts ?? "").trim().length > 2)
        .map((sg) => sg.email.trim().toLowerCase()),
    );
    for (const r of await storage.listSignupContactsForEvent(broadcast.eventId)) {
      const key = r.email.toLowerCase();
      // The ceremony slots are ours, not a podcaster's — never write to them.
      if (isHouse(key)) continue;
      if (counted.has(key) || connected.has(key)) continue;
      deduped.set(key, r);
    }
  }

  if (seg.startsWith("segment:")) {
    const segId = Number(seg.split(":")[1]);
    const segList = await storage.listSegments(broadcast.eventId ?? null);
    const found = segList.find((x) => x.id === segId);
    if (found) {
      const filter = JSON.parse(found.filterJson) as Parameters<typeof storage.resolveSegment>[0];
      for (const r of await storage.resolveSegment(filter)) deduped.set(r.email.toLowerCase(), r);
    }
  }
  // Everyone we've tagged (Contact profile > Tags), still subscribed.
  if (seg.startsWith("tag:")) {
    const tag = seg.slice(4).trim().toLowerCase();
    for (const r of await storage.listActiveContactsWithTag(tag)) deduped.set(r.email.toLowerCase(), r);
  }
  if (seg.startsWith("engagement:")) {
    const [, bId, engType] = seg.split(":");
    for (const r of await storage.getEngagementRecipients(Number(bId), engType as any)) {
      deduped.set(r.email.toLowerCase(), r);
    }
  }
  // Nobody who has unsubscribed, whichever list they came in on (bookings
  // and the audience-link list didn't check before).
  const stopped = await storage.listUnsubscribedEmails();
  return Array.from(deduped.values()).filter((r) => !stopped.has(r.email.trim().toLowerCase()));
}

/** "The Podcast Marathon · Oct 5, 2026" — the banner line on broadcast emails,
 *  read from the event so it can never contradict the schedule. */
async function broadcastBannerTitle(eventId?: number | null): Promise<string> {
  // A platform campaign (no event) is the platform's mail, not the Marathon's.
  if (eventId === null) return "MilitaryVoices.io";
  try {
    const ev = (eventId ? await storage.getEventById(eventId) : undefined) ?? (await storage.getFeaturedEvent());
    const when = new Intl.DateTimeFormat("en-US", {
      month: "short", day: "numeric", year: "numeric", timeZone: "America/New_York",
    }).format(new Date(ev.startAtUtc));
    return `${ev.name} · ${when}`;
  } catch {
    return "The Podcast Marathon";
  }
}

/** The internal rehearsal account (studio 13): a standing View-as seat for the admin. Never a customer. */
const STUDIO_TEST_SEAT = "hello+studiotest@militaryvoices.ai";

export function registerRoutes(app: Express): void {
  // militarycreatoreconomy.com: its own page, robots and sitemap, before anything else.
  registerMce(app);
  registerDiscoveryRoutes(app);
  // ---- Public: events list (for "Choose Your Event") -------------------------
  app.get("/api/events", async (_req, res) => {
    publicCache(res, 60);
    const rows = (await storage.listEvents()).filter((e) => e.visible);
    res.json(rows.map(toPublicEvent));
  });

  // ---- Public: event config (featured by default, or ?slug=) -----------------
  // ---- Search engines -----------------------------------------------------------
  //      Built from the real events rather than kept as a static file, so a new
  //      event is discoverable the moment it's published.
  /**
   * Post the podcaster's own promo card to the accounts they've connected.
   * The image is the one we generate for them, so there is nothing to make
   * and nothing to upload — they pick the accounts and press the button.
   */
  app.post("/api/host/share/publish", requireHostSession, async (req, res) => {
    const email = (req as any).hostEmail as string;
    if (!isUploadPostConfigured()) {
      res.status(400).json({ message: "Posting isn't switched on yet." });
      return;
    }
    const profile = await storage.getProfileByEmail(email);
    if (!profile?.uploadPostUsername) {
      res.status(400).json({ message: "Connect an account first, on the Integrations tab." });
      return;
    }
    if (await socialBlocked(email, res)) return;

    // YouTube takes videos, not stills — offering it here would only produce a
    // failure at the far end.
    const PHOTO_PLATFORMS = ["instagram", "tiktok", "x", "linkedin", "facebook", "threads", "pinterest"];
    const platforms = await dropFacebookIfOff(email, (Array.isArray(req.body?.platforms) ? req.body.platforms.map(String) : []).filter((p: string) =>
      PHOTO_PLATFORMS.includes(p),
    ) as string[]);
    if (platforms.length === 0) {
      res.status(400).json({ message: "Pick at least one account that takes images." });
      return;
    }
    const requested = String(req.body?.size ?? "square");
    const size: CardSize = requested in CARD_SIZES ? (requested as CardSize) : "square";

    const featured = await storage.getFeaturedEvent();
    const signup = (await storage.listSignups(featured.id)).find(
      (x) => x.status !== "cancelled" && x.email.trim().toLowerCase() === email.toLowerCase(),
    );
    if (!signup) {
      res.status(400).json({ message: "Claim a time slot first — there's nothing to announce yet." });
      return;
    }

    const origin = SITE_ORIGIN;
    const blockStart = new Date(
      new Date(featured.startAtUtc).getTime() + signup.slotIndex * featured.slotMinutes * 60000,
    );
    const onAir = onAirWindowServer(blockStart, featured.onAirMinutes, featured.bufferMinutes, featured.bufferPosition);
    const tz = signup.timezone || "America/New_York";
    const whenLabel = `${formatDateTimeInZone(onAir.start, tz)} ${zoneAbbrev(onAir.start, tz)}`;

    const caption =
      typeof req.body?.caption === "string" && req.body.caption.trim()
        ? String(req.body.caption)
        : `I'm live on National Military Podcast Day. ${signup.podcastName} — ${whenLabel}. ` +
          `Set a reminder and tune in: ${origin}/s/${signup.id}`;

    try {
      // Upload-Post fetches the image itself, so hand it the generated card's
      // public URL rather than shipping bytes through this request.
      const result = await publishPhoto({
        username: profile.uploadPostUsername,
        platforms,
        photoUrl: `${origin}/og/slot/${signup.id}.jpg?size=${size}`,
        title: caption,
      });
      res.json({ ok: true, platforms, result });
    } catch (err) {
      res.status(502).json({ message: (err as Error).message });
    }
  });

  // ---- Scheduled nudges --------------------------------------------------------
  //      One hourly pass. Idempotent: every send is claimed in the database
  //      first, so a double-fired cron, a retry or a mid-run redeploy cannot
  //      email anyone twice.

  /** Everything a nudge says about one booking. Shared by the sender and the
   *  admin preview so what you review is what actually goes out. */
  async function buildNudgePayload(signup: SignupRow, event: EventRow) {
    const blockStart = new Date(new Date(event.startAtUtc).getTime() + signup.slotIndex * event.slotMinutes * 60000);
    const onAir = onAirWindowServer(blockStart, event.onAirMinutes, event.bufferMinutes, event.bufferPosition);
    const tz = signup.timezone || "America/New_York";
    // A cron run has no request to read a host from.
    const origin = SITE_ORIGIN;
    const show = await storage.getEventShow(signup.email, event.id).catch(() => undefined);

    const outstanding: string[] = [];
    if (!(await storage.listAssetsByEmail(signup.email)).length) {
      outstanding.push("Nothing uploaded yet — intro, outro, slides or images.");
    }
    if (!signup.socialAccounts || signup.socialAccounts === "[]") {
      outstanding.push("No social accounts connected, so no follow buttons on your card.");
    }
    if (show?.showFormat === "prerecorded" && !show.recordingUrl) {
      outstanding.push("We still need the file for your recorded episode.");
    }

    return {
      to: signup.email,
      hostName: signup.hostName,
      podcastName: signup.podcastName,
      eventName: event.name,
      onAirLabel: `${formatDateTimeInZone(onAir.start, tz)} ${zoneAbbrev(onAir.start, tz)}`,
      dashboardUrl: `${origin}/host/dashboard`,
      // Their own link: joining through it tags them, so their scene finds them.
      studioUrl: `${origin}/studio?s=${signup.id}`,
      shareUrl: `${origin}/s/${signup.id}`,
      outstanding,
    };
  }

  const NUDGE_LEAD_MS: Record<NudgeKind, number> = {
    prep: 14 * 24 * 3600_000,
    final: 2 * 24 * 3600_000,
    onair: 60 * 60_000,
  };

  /** Work out and send whatever is due. Safe to call as often as you like. */
  async function runNudges(opts: { dryRun?: boolean } = {}) {
    const now = Date.now();
    const events = await storage.listEvents();
    const out: { signupId: number; to: string; kind: NudgeKind; sent: boolean; suppressed: NudgeKind[] }[] = [];

    const dxIds = await dxEventIds();
    const dxOff = await radioOff();
    for (const event of events) {
      const signups = (await storage.listSignups(event.id)).filter((x) => x.status !== "cancelled");
      if (signups.length === 0) continue;
      const isDx = dxIds.includes(event.id);
      const shows = await Promise.all(
        signups.map((sg) => storage.getEventShow(sg.email, event.id).catch(() => undefined)),
      );
      const already = await storage.listNudgesForSignups(signups.map((x) => x.id));
      const sentKeys = new Set(already.map((n) => `${n.signupId}:${n.kind}`));

      for (let i = 0; i < signups.length; i++) {
        const signup = signups[i];
        const onAir = onAirFor(event, signup.slotIndex, signup.slotSpan);
        // Nothing to nudge about once they're on.
        if (onAir.start.getTime() <= now) continue;

        const due = NUDGE_KINDS.filter(
          (k) => now >= onAir.start.getTime() - NUDGE_LEAD_MS[k] && !sentKeys.has(`${signup.id}:${k}`),
        );
        if (due.length === 0) continue;

        // Only the most urgent one goes out. Somebody who books three days
        // before their slot should not receive "two weeks to go".
        const kind = due[due.length - 1];
        const suppressed = due.slice(0, -1);

        // Radio switched off: nothing goes to its hosts. What came due is marked as not sent, so switching Radio
        // back on never sends a late one; a reminder that comes due after that goes out as usual.
        if (isDx && dxOff) {
          if (!opts.dryRun) for (const k of due) await storage.claimNudge(signup.id, k, false);
          out.push({ signupId: signup.id, to: signup.email, kind, sent: false, suppressed: due });
          continue;
        }

        if (opts.dryRun) {
          out.push({ signupId: signup.id, to: signup.email, kind, sent: false, suppressed });
          continue;
        }

        for (const k of suppressed) await storage.claimNudge(signup.id, k, false);
        // Claim before sending: a missed nudge beats a duplicate.
        if (!(await storage.claimNudge(signup.id, kind, true))) continue;

        let sent: string | null = null;
        // MilitaryVoices Radio has its own two reminders, in its own look, pointing at its page and booth.
        // No two-week one: the Marathon's uploads checklist doesn't apply.
        if (isDx) {
          if (kind === "prep") { out.push({ signupId: signup.id, to: signup.email, kind, sent: false, suppressed }); continue; }
          const { start, end } = slotWindow(event, signup.slotIndex, signup.slotSpan);
          const ET = "America/New_York";
          const d = (x: Date, o: Intl.DateTimeFormatOptions) => x.toLocaleString("en-US", { timeZone: ET, ...o });
          try {
            sent = await sendDxReminder(kind === "final" ? "final" : "onair", {
              to: signup.email,
              hostName: signup.hostName,
              show: signup.podcastName,
              about: signup.notes,
              whenLabel: `${d(start, { weekday: "long", month: "long", day: "numeric" })} · ${d(start, { hour: "numeric", minute: "2-digit" })}–${d(end, { hour: "numeric", minute: "2-digit" })} ET`,
              liveLabel: `${d(onAir.start, { hour: "numeric", minute: "2-digit" })} ET`,
              pageUrl: `${PUBLIC_ORIGIN}/radio/book?show=${signup.id}`,
              boothUrl: `${PUBLIC_ORIGIN}/booth/${signup.id}`,
              ...(isRecorded(signup) ? { recorded: await (async () => {
                const v = await vodStatus(event, signup);
                return { state: v.state, reason: v.reason, closesLabel: `${d(new Date(vodChangesCloseMs(event, signup)), { hour: "numeric", minute: "2-digit" })} ET` };
              })() } : {}),
            });
            if (!sent) await storage.releaseNudge(signup.id, kind);
          } catch (err) {
            console.error(`DX reminder ${kind} failed for signup ${signup.id}:`, err);
          }
          out.push({ signupId: signup.id, to: signup.email, kind, sent: !!sent, suppressed });
          if (sent) await storage.recordCadenceSend(event.id, kind, signup.email, sent).catch(() => {});
          continue;
        }

        const payload = await buildNudgePayload(signup, event);

        const send = kind === "prep" ? sendPrepNudge : kind === "final" ? sendFinalNudge : sendOnAirNudge;
        try {
          sent = await send(payload);
          if (!sent) {
            // A definite rejection from Resend — nothing was delivered, so
            // hand the claim back and let the next hour try again. A thrown
            // error is ambiguous (it may have arrived), so that one keeps the
            // claim and stays missed rather than risking a duplicate.
            await storage.releaseNudge(signup.id, kind);
          }
        } catch (err) {
          console.error(`Nudge ${kind} failed for signup ${signup.id}:`, err);
        }
        out.push({ signupId: signup.id, to: signup.email, kind, sent: !!sent, suppressed });
        if (sent) await storage.recordCadenceSend(event.id, kind, signup.email, sent).catch(() => {});
      }
    }
    return out;
  }

  /**
   * Vercel's scheduler calls this. It sends the bearer token from CRON_SECRET
   * when that is set; an admin can also call it by hand. Without a secret set
   * we refuse in production rather than leave a mailer open to the internet.
   */
  /**
   * Send all three nudges to one address, so the copy can be read the way a
   * podcaster will read it. Records nothing, so it can't stop a real nudge
   * going out later, and it only ever mails the address you name.
   */
  // Send one of the outward emails to an address you name, to see the design.
  /** Send one hand-written email. Admin only, one recipient, no templating. */
  app.post("/api/admin/emails/send-one", requireAdmin, async (req, res) => {
    const to = String(req.body?.to ?? "").trim();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(to)) {
      return res.status(400).json({ message: "Need one valid email address." });
    }
    const subject = String(req.body?.subject ?? "").trim().slice(0, 200);
    const html = String(req.body?.html ?? "");
    const text = String(req.body?.text ?? "");
    if (!subject || (!html && !text)) {
      return res.status(400).json({ message: "Need a subject and a body." });
    }
    if (html.length > 200_000 || text.length > 100_000) {
      return res.status(413).json({ message: "That email is too long to send." });
    }
    // A named sender on our own domain — a producer writing as himself.
    // Only our domain: Resend refuses anything else, and so should we.
    const fromRaw = String(req.body?.from ?? "").trim();
    const fromAddr = (fromRaw.match(/<([^>]+)>/)?.[1] ?? fromRaw).trim().toLowerCase();
    if (fromRaw && !/@militaryvoices?\.(ai|io)$/.test(fromAddr)) return res.status(400).json({ message: "The sender has to be on our domain." });
    const headers: Record<string, string> = {};
    if (req.body?.inReplyTo) { headers["In-Reply-To"] = String(req.body.inReplyTo); headers["References"] = String(req.body.inReplyTo); }
    // Visible copies (an introduction): up to three, our own validity check.
    const cc = (Array.isArray(req.body?.cc) ? req.body.cc : []).map((x: unknown) => String(x ?? "").trim()).filter((x: string) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(x)).slice(0, 3);
    // Small files go along as base64 (a PDF); Resend takes the body itself.
    const files = (Array.isArray(req.body?.files) ? req.body.files : []).slice(0, 3)
      .map((f: { filename?: unknown; content?: unknown }) => ({ filename: String(f?.filename ?? "").replace(/[^\w.\- ]/g, "_").slice(-80), content: String(f?.content ?? "") }))
      .filter((f: { filename: string; content: string }) => f.filename && /^[A-Za-z0-9+/=]+$/.test(f.content) && f.content.length < 8_000_000);
    const id = await sendOneOffEmail({ kind: "admin-send", to, subject, html, text, replyTo: String(req.body?.replyTo ?? "") || undefined, from: fromRaw || undefined, headers, ...(files.length ? { attachments: files } : {}), ...(cc.length ? { cc } : {}) });
    if (!id) return res.status(502).json({ message: "The mail provider didn't accept it." });
    console.log(`One-off email sent to ${to}: ${subject}`);
    // Filed under a campaign row so the activity log and each contact's
    // history show it. Never fails the send — that has already happened.
    try {
      const featured = await storage.getFeaturedEvent();
      await storage.recordOneOffSend({
        eventId: featured?.id ?? null,
        subject,
        bodyText: text || html.replace(/<style[\s\S]*?<\/style>/gi, "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim(),
        sender: String(req.body?.sender ?? "team"),
        banner: String(req.body?.banner ?? "podcasters"),
        email: to,
        resendId: id,
      });
    } catch (err) {
      console.error("One-off email sent but not logged:", err);
    }
    res.json({ id, to });
  });

  /**
   * A house file, through the server.
   *
   * A browser cannot PUT to the bucket — it has no CORS policy — so a small
   * file (a screenshot, a still) comes here as a data URL and is put from
   * the server. Register it afterwards with /api/admin/media.
   */
  app.post("/api/admin/house-upload", requireAdmin, async (req, res) => {
    const name = String(req.body?.fileName ?? "file").replace(/[^a-zA-Z0-9._-]/g, "_").slice(-80);
    const dataUrl = String(req.body?.dataUrl ?? "");
    const m = /^data:([a-z]+\/[a-z0-9.+-]+);base64,(.+)$/i.exec(dataUrl);
    if (!m) return res.status(400).json({ message: "Send a data URL." });
    const body = Buffer.from(m[2], "base64");
    if (body.length > 8 * 1024 * 1024) return res.status(413).json({ message: "Too big for this door — use the upload URL." });
    const key = `studio/house/${Date.now()}-${crypto.randomBytes(4).toString("hex")}-${name}`;
    try {
      await putRecordingObject(key, body, m[1]);
      res.json({ storageKey: key, sizeBytes: body.length });
    } catch (err) {
      console.error("House upload failed:", err);
      res.status(502).json({ message: (err as Error).message });
    }
  });

  /** Everyone who has had email from us, for the activity log's by-contact view. */
  app.get("/api/admin/emails/recipients", requireAdmin, async (req, res) => {
    const eventId = Number(req.query.eventId) || (await storage.getFeaturedEvent())?.id;
    noStore(res);
    res.json(eventId ? await storage.listEmailRecipients(eventId) : []);
  });

  app.post("/api/admin/emails/preview", requireAdmin, async (req, res) => {
    const to = String(req.body?.to || "").trim();
    const kind = String(req.body?.kind || "welcome");
    if (!to.includes("@")) {
      res.status(400).json({ message: "Give me an address to send to." });
      return;
    }
    let sent: boolean | string | null = false;
    if (kind === "schedule") {
      sent = await sendScheduleReference(to);
    } else if (kind === "starting") {
      sent = await sendListenerStartingSoon({
        to,
        name: "Jamie",
        podcastName: "The Devil Dawg Podcast",
        hostName: "Riccoh Player",
        timeLabel: "9:30 AM EDT",
        minutesAway: 30,
        watchUrl: `${PUBLIC_ORIGIN}/watch`,
        cardUrl: `${PUBLIC_ORIGIN}/agenda?slot=5`,
        youtubeUrl: "", // not ours: the channel at that handle is someone else's (Social, 9 Dec)
      });
    } else {
      const featured = await storage.getFeaturedEvent();
      const active = (await storage.listSignups(featured.id)).filter((x) => x.status !== "cancelled");
      const signup = active[active.length - 1];
      sent = await sendConfirmationEmail({
        to,
        hostName: signup?.hostName || "Riccoh",
        podcastName: signup?.podcastName || "The Devil Dawg Podcast",
        eventName: featured.name,
        onAirStartLabel: "Mon, Oct 5 · 9:30 AM",
        onAirEndLabel: "9:55 AM",
        timezoneLabel: "US Eastern (EDT)",
        agendaUrl: `${PUBLIC_ORIGIN}/agenda`,
      });
    }
    res.json({ to, kind, sent: !!sent });
  });

  app.post("/api/admin/nudges/preview", requireAdmin, async (req, res) => {
    const to = String(req.body?.to || "").trim();
    if (!to.includes("@")) {
      res.status(400).json({ message: "Give me an address to send to." });
      return;
    }
    const explicit = Number(req.body?.signupId) || null;
    const featured = await storage.getFeaturedEvent();
    const active = (await storage.listSignups(featured.id)).filter((x) => x.status !== "cancelled");
    const signup = explicit ? active.find((x) => x.id === explicit) : active[active.length - 1];
    if (!signup) {
      res.status(404).json({ message: "No booking to build a preview from." });
      return;
    }

    const base = await buildNudgePayload(signup, featured);
    const payload = { ...base, to };
    const sent: Record<string, boolean> = {};
    for (const [kind, send] of [
      ["prep", sendPrepNudge],
      ["final", sendFinalNudge],
      ["onair", sendOnAirNudge],
    ] as const) {
      try {
        sent[kind] = !!(await send(payload));
      } catch (err) {
        console.error(`Preview ${kind} failed:`, err);
        sent[kind] = false;
      }
    }
    res.json({ to, basedOn: signup.podcastName, sent });
  });

  /**
   * One email as it arrives, for the eye icon on the activity log.
   *
   * Campaigns render from their stored body. The automatic ones have no body
   * to store — their wording lives in code and carries per-person detail — so
   * they are rendered for the most recent booking, the same stand-in the
   * "send me a preview" buttons use.
   */
  app.get("/api/admin/email-preview", requireAdmin, async (req, res) => {
    const broadcastId = Number(req.query.broadcastId) || 0;
    let cadence = String(req.query.cadence || "");
    let b: BroadcastRow | undefined;
    if (broadcastId) {
      b = await storage.getBroadcast(broadcastId);
      if (!b) return res.status(404).json({ message: "No such email." });
      if (b.source.startsWith("cadence:") && !b.bodyText.trim()) cadence = b.source.slice("cadence:".length);
    }
    noStore(res);
    if (cadence) {
      const featured = await storage.getFeaturedEvent();
      const active = (await storage.listSignups(featured.id)).filter((x) => x.status !== "cancelled");
      const signup = active[active.length - 1];
      if (!signup) return res.status(404).json({ message: "No booking to build a preview from." });
      if (cadence === "confirmation") {
        const r = renderConfirmationEmail({
          to: signup.email,
          hostName: signup.hostName,
          podcastName: signup.podcastName,
          eventName: featured.name,
          onAirStartLabel: "Mon, Oct 5 · 9:30 AM",
          onAirEndLabel: "9:55 AM",
          timezoneLabel: "US Eastern (EDT)",
          agendaUrl: `${PUBLIC_ORIGIN}/agenda`,
        });
        return res.type("html").send(r.html);
      }
      if (cadence === "prep" || cadence === "final" || cadence === "onair") {
        const r = renderNudge(cadence, { ...(await buildNudgePayload(signup, featured)), to: signup.email });
        return res.type("html").send(r.html);
      }
      return res.status(404).json({ message: "Nothing stored to preview for that email." });
    }
    if (!b) return res.status(400).json({ message: "Say which email." });
    const senderMember = await resolveTeamSender(b.sender ?? "team");
    const rendered = renderBroadcastEmail({
      to: "preview@militaryvoices.ai",
      firstName: "Sam",
      subject: b.subject,
      bodyText: b.bodyText,
      unsubscribeUrl: "#",
      sender: b.sender,
      banner: b.banner,
      senderMember,
      bannerTitle: await broadcastBannerTitle(b.eventId ?? null),
    });
    res.type("html").send(rendered.html);
  });

  //      Vercel's scheduler issues GET, so both verbs are accepted — a
  //      POST-only route here would simply never have fired.
  const nudgeHandler: RequestHandler = async (req, res) => {
    const secret = process.env.CRON_SECRET;
    const bearer = (req.header("authorization") || "").replace(/^Bearer /i, "");
    const isCron = !!secret && bearer === secret;
    let isAdmin = false;
    const sessionEmail = getAdminEmail(req);
    if (sessionEmail && (await storage.isAdminEmail(sessionEmail))) isAdmin = true;
    if (!isAdmin && (await adminKeyOk(req))) isAdmin = true;
    if (!isCron && !isAdmin) {
      res.status(401).json({ message: "Not authorised." });
      return;
    }
    const dryRun = req.query.dryRun === "1" || req.body?.dryRun === true;
    const results = await runNudges({ dryRun });
    const posts = dryRun ? [] : await runCampaign();
    const listeners = await runListenerReminders({ dryRun });
    res.json({ dryRun, considered: results.length, results, posts, listeners });
  };
  app.get("/api/cron/nudges", nudgeHandler);
  app.post("/api/cron/nudges", nudgeHandler);

  /**
   * Send a broadcast this sender has claimed (storage.claimBroadcast) to everyone in its segment it hasn't reached
   * yet, each send recorded as it goes, then mark it sent. A run that stops partway leaves it "sending"; whoever
   * carries it on after the lease skips everyone already in broadcast_sends, so nobody gets it twice.
   */
  async function deliverClaimedBroadcast(
    broadcast: BroadcastRow,
    recipients: Awaited<ReturnType<typeof resolveBroadcastRecipients>>,
    emailFor: (r: (typeof recipients)[number]) => Promise<Parameters<typeof sendBroadcastEmail>[0]>,
  ): Promise<{ sent: number; failed: number; skipped: number; total: number; reached: number }> {
    return deliverClaimed(recipients, {
      sentTo: () => storage.broadcastSentTo(broadcast.id),
      send: (email) => sendBroadcastEmail(email),
      record: (to, sendId) => storage.recordBroadcastSend(broadcast.id, to, sendId),
      markSent: () => storage.markBroadcastSent(broadcast.id),
      emailFor,
      onError: (err) => console.error(`Broadcast ${broadcast.id} to one recipient failed:`, (err as Error).message),
    });
  }

  /** Hourly cron: fire any scheduled broadcasts whose time has come, and carry on any whose sender stopped partway. */
  const scheduledBroadcastHandler: RequestHandler = async (req, res) => {
    const cronSecret = process.env.CRON_SECRET;
    const auth = (req.headers.authorization ?? "").replace(/^Bearer\s+/i, "");
    if (cronSecret && auth !== cronSecret) {
      res.status(401).json({ message: "Not authorised." });
      return;
    }
    const due = await storage.listDueBroadcastIds();
    let fired = 0;
    const runs: unknown[] = [];
    for (const id of due) {
      // Claimed first: another run (or a Send now press) that already has it is left to it.
      const broadcast = await storage.claimBroadcast(id, ["scheduled"]);
      if (!broadcast) continue;
      try {
        const recipients = await resolveBroadcastRecipients(broadcast);
        const senderMember = await resolveTeamSender(broadcast.sender ?? "team");
        const bannerTitle = await broadcastBannerTitle(broadcast.eventId ?? null);
        const out = await deliverClaimedBroadcast(broadcast, recipients, async (r) => ({
          to: r.email,
          firstName: r.firstName,
          slotLabel: r.slotLabel,
          subject: broadcast.subject,
          bodyText: broadcast.bodyText,
          preheader: broadcast.preheader,
          unsubscribeUrl: unsubscribeUrl(req, r.email),
          sender: broadcast.sender ?? "team",
          banner: broadcast.banner ?? "welcome",
          senderMember: senderMember ?? undefined,
          bannerTitle,
        }));
        runs.push({ id, ...out });
        fired++;
      } catch (err) {
        // Left "sending": after the lease the next run carries on with whoever it hasn't reached.
        console.error(`Scheduled broadcast ${id} failed:`, err);
      }
    }
    res.json({ fired, total: due.length, runs });
  };
  app.get("/api/cron/broadcasts", scheduledBroadcastHandler);
  app.post("/api/cron/broadcasts", scheduledBroadcastHandler);

  /**
   * Hourly cron: send the "remind me later" follow-ups whose three days are up.
   *
   * It re-sends the same broadcast to the one person who asked for it, which
   * is what they actually said yes to — a differently-worded second attempt
   * would be a new email they never agreed to receive. The follow-up itself
   * carries no further "remind me later" link: once is a courtesy, twice is a
   * loop somebody can sit in forever without us ever noticing.
   */
  const followUpHandler: RequestHandler = async (req, res) => {
    const cronSecret = process.env.CRON_SECRET;
    const auth = (req.headers.authorization ?? "").replace(/^Bearer\s+/i, "");
    if (cronSecret && auth !== cronSecret) {
      res.status(401).json({ message: "Not authorised." });
      return;
    }
    const due = await storage.listDueFollowUps(new Date().toISOString());
    const origin = `${req.protocol}://${req.get("host")}`;
    let sent = 0;
    for (const f of due) {
      // Claimed first: a send that then fails loses one follow-up rather than
      // repeating it every hour until somebody notices.
      if (!(await storage.claimFollowUp(f.id))) continue;
      try {
        const broadcast = (await storage.listBroadcasts(null)).find((b) => b.id === f.broadcastId);
        if (!broadcast) continue;
        const senderMember = await resolveTeamSender(broadcast.sender ?? "team");
        const resendId = await sendBroadcastEmail({
          to: f.email,
          firstName: "",
          slotLabel: await slotLabelForEmail(broadcast.eventId, f.email),
          subject: broadcast.subject,
          bodyText: broadcast.bodyText,
          preheader: broadcast.preheader,
          unsubscribeUrl: unsubscribeUrl(req, f.email),
          sender: broadcast.sender ?? "team",
          banner: broadcast.banner ?? "welcome",
          senderMember: senderMember ?? undefined,
          bannerTitle: await broadcastBannerTitle(broadcast.eventId ?? null),
        });
        if (resendId) {
          sent++;
          await storage.recordBroadcastSend(broadcast.id, f.email, resendId);
        }
      } catch (err) {
        console.error(`Follow-up ${f.id} failed:`, err);
      }
    }
    res.json({ sent, due: due.length });
  };
  app.get("/api/cron/follow-ups", followUpHandler);
  app.post("/api/cron/follow-ups", followUpHandler);

  /**
   * Keep the sponsor pages' audience figures current on their own.
   *
   * They were a stored snapshot refreshed only when an admin remembered to
   * press a button, which meant the number on a live sponsor page drifted
   * further from the truth every time a host joined or connected an account.
   * Once a day is the right cadence: the upstream call costs one request per
   * podcaster, and these are 30-day rolling figures that do not move hourly.
   */
  const audienceRefreshHandler: RequestHandler = async (req, res) => {
    // Only Vercel's cron (it sends CRON_SECRET): anyone else could run it, and the reach refresh spends paid look-ups.
    if (process.env.CRON_SECRET && (req.headers.authorization ?? "").replace(/^Bearer\s+/i, "") !== process.env.CRON_SECRET) {
      res.status(401).json({ message: "Not authorised." });
      return;
    }
    try {
      const featured = await storage.getFeaturedEvent();
      const snap = await buildAudienceSnapshot(featured?.id);
      // A run that comes back with nothing — the provider down, the key
      // rotated — must not wipe a good snapshot off the flyers.
      if (snap.followers <= 0) {
        res.json({ skipped: "no figures returned; keeping the previous snapshot" });
        return;
      }
      await saveAudienceSnapshot(snap);
      res.json({ followers: snap.followers, channels: snap.channels, shows: snap.shows });
    } catch (err) {
      console.error("Audience refresh failed:", err);
      res.status(502).json({ message: (err as Error).message });
    }
  };
  /**
   * Clear egress flags whose egress has died.
   *
   * A studio keeps an egress id and a status so the console knows whether it
   * is on. Nothing clears them when an egress ends without telling us — a
   * crashed worker, a room that emptied, a laptop closed mid-session — so the
   * flags outlive the thing they describe. A producer then walks into a room
   * that says RECORDING, cannot stop it because there is nothing to stop, and
   * has no way to tell whether they are on air. The watch page reads the same
   * status to decide whether to show a LIVE badge.
   *
   * Runs on the same sweep as the nudges, and never touches an egress LiveKit
   * still reports as running.
   */
  /** Record how a recording really ended, from LiveKit itself; a saved one goes on to clipping like any other. */
  async function settleRecording(egressId: string, fallbackUrl: string): Promise<string> {
    const o = await egressOutcome(egressId).catch(() => null);
    if (o?.ok) {
      const finished = await storage.finishRecording(egressId, { status: "Ready", url: o.filename || fallbackUrl, durationSec: o.durationSec, sizeBytes: o.size, error: "" });
      if (finished?.eventId) await planSegments(finished.eventId).catch((err) => console.error("Planning segments failed:", err));
      if (finished?.id && agentToken()) await storage.setClipStatus(finished.id, "queued", "");
      // A recording in their own studio: they hear that it is in their Library. The webhook does the same; whichever
      // gets there first sends it, and "libmailed:<id>" keeps the other from sending it again.
      if (finished?.id) {
        const mail = mailStudioRecordingOnce(finished).then((r) => r.sent).catch((err) => { console.error("Library email failed:", (err as Error).message); return false; });
        try { waitUntil(mail); } catch { /* not on Vercel */ }
      }
      // Missed callback or not, a Production account's own-studio recording goes to post-production (PM, 7 Dec).
      if (finished?.id) await packageOwnStudio(finished.id);
      return "Ready";
    }
    await storage.finishRecording(egressId, { status: "Failed", error: o?.error || "Egress ended without a completion callback; reconciled from LiveKit." });
    return "Failed";
  }

  /**
   * A recording never reaches LiveKit's 3-hour cap (5 Oct: it ended a file at
   * 4:47 PM and about 10 minutes weren't recorded). Past 2 hours, a new file
   * starts alongside the running one; the old one stops on the next pass, so
   * the two overlap by up to a quarter hour and nothing is lost.
   */
  async function rollLongRecordings(req: Request, running: Set<string>): Promise<number> {
    let rolled = 0;
    const open = await storage.listUnfinishedRecordings();
    for (const st of await storage.listAllStudios()) {
      // Last pass's old file, now that its successor has been running a while.
      const retiring = await storage.getSetting(`retire_egress:${st.id}`);
      if (retiring && retiring !== st.recordingEgressId) {
        await stopEgressById(retiring).catch((err) => console.warn("Old recording already stopped:", (err as Error).message));
        await storage.setSetting(`retire_egress:${st.id}`, "");
      }
      if (!st.recordingEgressId || !running.has(st.recordingEgressId) || retiring) continue;
      const rec = open.find((r) => r.egressId === st.recordingEgressId);
      if (!rec || Date.now() - Date.parse(rec.startedAt) < 2 * 3600_000) continue;
      const stamp = new Date().toISOString().replace(/[:.]/g, "-");
      const filepath = `event-${st.eventId}/${stamp}-continued.mp4`;
      // A MilitaryVoices Radio day films its program page, not the Marathon's stage.
      const tpl = (await dxEventIds()).includes(st.eventId) ? `${PUBLIC_ORIGIN}/dx/program` : templateBaseUrl(req) ?? `${PUBLIC_ORIGIN}/studio/composite`;
      const egressId = await startSegmentRecording(roomName(st.id), filepath, tpl);
      await storage.createRecording({ eventId: st.eventId, studioId: st.id, signupId: rec.signupId ?? null, email: rec.email, title: `${rec.title.replace(/ \(continued\)$/, "")} (continued)`, egressId, filepath });
      await storage.updateStudio(st.id, { recordingEgressId: egressId });
      await storage.setSetting(`retire_egress:${st.id}`, rec.egressId);
      rolled++;
    }
    return rolled;
  }

  const reconcileEgressHandler: RequestHandler = async (req, res) => {
    // Only Vercel's cron (it sends CRON_SECRET): anyone else could run it, and the reach refresh spends paid look-ups.
    if (process.env.CRON_SECRET && (req.headers.authorization ?? "").replace(/^Bearer\s+/i, "") !== process.env.CRON_SECRET) {
      res.status(401).json({ message: "Not authorised." });
      return;
    }
    if (!isLiveKitConfigured()) {
      res.json({ skipped: "no media layer" });
      return;
    }
    let running: Set<string>;
    try {
      running = await runningEgressIds();
    } catch (err) {
      // Unreachable LiveKit is not evidence that anything stopped.
      res.status(502).json({ message: (err as Error).message });
      return;
    }
    let cleared = 0;
    for (const st of await storage.listAllStudios()) {
      const deadBroadcast = !!st.broadcastEgressId && !running.has(st.broadcastEgressId);
      const deadRecording = !!st.recordingEgressId && !running.has(st.recordingEgressId);
      const falselyLive = st.status === "Live" && (!st.broadcastEgressId || deadBroadcast);
      if (!deadBroadcast && !deadRecording && !falselyLive) continue;
      await storage.updateStudio(st.id, {
        ...(deadBroadcast ? { broadcastEgressId: "" } : {}),
        ...(deadRecording ? { recordingEgressId: "" } : {}),
        ...(falselyLive ? { status: "Offline" } : {}),
      });
      cleared++;
    }
    for (const r of await storage.listUnfinishedRecordings()) {
      if (running.has(r.egressId)) continue;
      // The callback can go missing while the file saved fine (a 33-minute
      // studio recording on 3 Oct was marked Failed this way): ask LiveKit.
      await settleRecording(r.egressId, r.url);
      cleared++;
    }
    // Separate tracks whose egress_ended never came (Pro, 22 Dec). Never throws.
    cleared += await reconcileTracks(true);
    const rolled = await rollLongRecordings(req, running).catch((err) => { console.error("Rolling recordings failed:", err); return 0; });
    res.json({ cleared, rolled, running: running.size });
  };
  app.post("/api/admin/recordings/:id/recheck", requireAdmin, async (req, res) => {
    const r = (await storage.listRecordings()).find((x) => x.id === Number(req.params.id));
    if (!r?.egressId) return res.status(404).json({ message: "No such recording." });
    res.json({ status: await settleRecording(r.egressId, r.url) });
  });
  app.get("/api/cron/reconcile", reconcileEgressHandler);
  app.post("/api/cron/reconcile", reconcileEgressHandler);

  app.get("/api/cron/reach", audienceRefreshHandler);
  app.post("/api/cron/reach", audienceRefreshHandler);

  // ---- A podcaster's own share link -------------------------------------------
  //      /s/:id unfurls with their artwork and their time, then sends the
  //      reader to their card on the agenda. Static tags in index.html can't
  //      vary per podcaster, so this route serves its own HTML.

  /** Everything both share routes need, or null if the slot isn't live. */
  async function shareSubject(id: number) {
    const signup = await storage.getSignupById(id);
    if (!signup || signup.status === "cancelled") return null;
    const event = await storage.getEventById(signup.eventId);
    if (!event) return null;
    const blockStart = new Date(new Date(event.startAtUtc).getTime() + signup.slotIndex * event.slotMinutes * 60000);
    const onAir = onAirWindowServer(blockStart, event.onAirMinutes, event.bufferMinutes, event.bufferPosition);
    const tz = signup.timezone || "America/New_York";
    return {
      signup,
      event,
      whenLabel: `${formatDateTimeInZone(onAir.start, tz)} ${zoneAbbrev(onAir.start, tz)}`,
    };
  }

  app.get("/og/slot/:id.jpg", async (req, res) => {
    const found = await shareSubject(Number(req.params.id));
    if (!found) {
      res.status(404).end();
      return;
    }
    const { signup, whenLabel } = found;
    const origin = `${req.protocol}://${req.get("host")}`;
    const photo = signup.photoUrl
      ? signup.photoUrl.startsWith("http")
        ? signup.photoUrl
        : `${origin}${signup.photoUrl}`
      : undefined;
    const requested = String(req.query.size ?? "wide");
    const size: CardSize = requested in CARD_SIZES ? (requested as CardSize) : "wide";
    const jpg = await buildShareCard(
      { podcastName: signup.podcastName, hostName: signup.hostName, whenLabel, photoUrl: photo },
      size,
    );
    // Scrapers fetch this once and cache hard; so should the CDN.
    res.setHeader("Content-Type", "image/jpeg");
    res.setHeader("Cache-Control", "public, max-age=3600, s-maxage=86400");
    res.end(jpg);
  });

  /**
   * The whole board on one image, and one show framed as a spotlight.
   *
   * These are what the host posts. /og/slot already renders a card for a
   * podcaster's own share link; a spotlight is the same card addressed to a
   * listener rather than a follower — "come and watch this one" instead of
   * "this is my slot" — so it is the same renderer with different words, not a
   * second design to keep in sync.
   */
  app.get("/og/lineup.jpg", async (req, res) => {
    const ev = await publicEvent(typeof req.query.slug === "string" ? req.query.slug : undefined);
    if (!ev) {
      noStore(res);
      res.status(404).end();
      return;
    }
    const origin = `${req.protocol}://${req.get("host")}`;
    // Only the day itself: a booking parked past the end (the organisers'
    // own eyes-on account) is not on the lineup card.
    const lineupSlots = Math.floor((ev.durationHours * 60) / ev.slotMinutes);
    const signups = (await storage.listSignups(ev.id))
      .filter((sg) => sg.status !== "cancelled" && sg.slotIndex < lineupSlots)
      .sort((a, b) => a.slotIndex - b.slotIndex)
      // One face per person: Riccoh hosts the opening and the closing.
      .filter((sg, i, all) => !sg.email || all.findIndex((x) => x.email?.trim().toLowerCase() === sg.email.trim().toLowerCase()) === i);
    const requested = String(req.query.size ?? "square");
    const size: CardSize = requested in CARD_SIZES ? (requested as CardSize) : "square";
    const dateLabel = new Intl.DateTimeFormat("en-US", {
      month: "long", day: "numeric", timeZone: "America/New_York",
    }).format(new Date(ev.startAtUtc));

    const jpg = await buildLineupCard(
      {
        dateLabel,
        badgeUrl: `${origin}/nmpd-logo.png`,
        shows: signups.map((sg) => ({
          podcastName: sg.podcastName,
          photoUrl: sg.photoUrl
            ? sg.photoUrl.startsWith("http") ? sg.photoUrl : `${origin}${sg.photoUrl}`
            : undefined,
        })),
      },
      size,
    );
    res.setHeader("Content-Type", "image/jpeg");
    // Short, because the lineup grows: a host who signs up today should be on
    // the poster within the hour, not whenever the CDN feels like it.
    res.setHeader("Cache-Control", "public, max-age=300, s-maxage=900");
    res.end(jpg);
  });

  app.get("/og/spotlight/:id.jpg", async (req, res) => {
    const found = await shareSubject(Number(req.params.id));
    if (!found) {
      res.status(404).end();
      return;
    }
    const { signup, whenLabel } = found;
    const origin = `${req.protocol}://${req.get("host")}`;
    const photo = signup.photoUrl
      ? signup.photoUrl.startsWith("http") ? signup.photoUrl : `${origin}${signup.photoUrl}`
      : undefined;
    const requested = String(req.query.size ?? "square");
    const size: CardSize = requested in CARD_SIZES ? (requested as CardSize) : "square";
    const jpg = await buildShareCard(
      {
        podcastName: signup.podcastName,
        hostName: signup.hostName,
        whenLabel,
        photoUrl: photo,
        eyebrow: "IN THE SPOTLIGHT",
        subline: signup.hostName ? `Hosted by ${signup.hostName}` : undefined,
        footer: "Free to watch · register at militaryvoices.io",
      },
      size,
    );
    res.setHeader("Content-Type", "image/jpeg");
    res.setHeader("Cache-Control", "public, max-age=3600, s-maxage=86400");
    res.end(jpg);
  });

  // ---- Posting plan: six designed posts we publish from their accounts ------
  const PUBLIC_ORIGIN = SITE_ORIGIN;
  const CAMPAIGN_PLATFORMS = ["instagram", "tiktok", "x", "linkedin", "facebook", "threads"];

  async function campaignContext(signupId: number): Promise<(CampaignContext & { onAirStart: Date }) | null> {
    const found = await shareSubject(signupId);
    if (!found) return null;
    const { signup, event } = found;
    const blockStart = new Date(new Date(event.startAtUtc).getTime() + signup.slotIndex * event.slotMinutes * 60000);
    const onAir = onAirWindowServer(blockStart, event.onAirMinutes, event.bufferMinutes, event.bufferPosition);
    const tz = signup.timezone || "America/New_York";
    const eventDateLabel = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "America/New_York" })
      .format(new Date(event.startAtUtc));
    return {
      event,
      signup,
      onAirStart: onAir.start,
      whenLabel: found.whenLabel,
      timeLabel: `${formatTimeInZone(onAir.start, tz)} ${zoneAbbrev(onAir.start, tz)}`,
      eventDateLabel,
      shareUrl: `${PUBLIC_ORIGIN}/s/${signup.id}`,
      aboutUrl: `${PUBLIC_ORIGIN}/event/${event.slug || "marathon"}/about`,
    };
  }

  // The creative itself. Public, because Upload-Post fetches it by URL.
  app.get("/og/campaign/:signupId/:kind.jpg", async (req, res) => {
    const kind = req.params.kind;
    if (!isKind(kind)) {
      res.status(404).end();
      return;
    }
    const ctx = await campaignContext(Number(req.params.signupId));
    if (!ctx) {
      res.status(404).end();
      return;
    }
    const requested = String(req.query.size ?? "square");
    const size: CardSize = requested in CARD_SIZES ? (requested as CardSize) : "square";
    const input = cardInput(kind, ctx);
    if (input.photoUrl && !input.photoUrl.startsWith("http")) input.photoUrl = `${PUBLIC_ORIGIN}${input.photoUrl}`;
    const jpg = await buildShareCard(input, size);
    res.setHeader("Content-Type", "image/jpeg");
    res.setHeader("Cache-Control", "public, max-age=600, s-maxage=3600");
    res.end(jpg);
  });

  async function ownSignup(req: Request, res: Response, signupId: number) {
    const email = ((req as any).hostEmail as string).toLowerCase();
    const signup = await storage.getSignupById(signupId);
    if (!signup || signup.status === "cancelled" || signup.email.trim().toLowerCase() !== email) {
      res.status(404).json({ message: "That booking isn't yours, or it no longer exists." });
      return null;
    }
    return signup;
  }

  app.get("/api/host/campaign", requireHostSession, async (req, res) => {
    const signupId = Number(req.query.signupId);
    const signup = await ownSignup(req, res, signupId);
    if (!signup) return;
    const ctx = await campaignContext(signupId);
    if (!ctx) {
      res.status(404).json({ message: "No slot to plan around yet." });
      return;
    }
    const profile = await storage.getProfileByEmail(signup.email);
    const connected = parseSocialAccounts(profile?.socialAccounts)
      .map((a) => a.platform)
      .filter((p) => CAMPAIGN_PLATFORMS.includes(p));
    const rows = await storage.listCampaignPosts(signupId);
    const now = Date.now();
    const schedule = effectiveSchedule(ctx.event, ctx.onAirStart);
    const posts = KINDS.map((def) => {
      const row = rows.find((r) => r.kind === def.kind);
      const when = new Date(row?.status === "planned" || !row ? schedule.get(def.kind)!.toISOString() : row.scheduledFor);
      return {
        kind: def.kind,
        label: def.label,
        blurb: def.blurb,
        scheduledFor: when.toISOString(),
        // Within the hour of now: the cron picks it up on its next pass.
        past: when.getTime() <= now + 3600000,
        selected: Boolean(row),
        status: row?.status ?? null,
        platforms: row ? row.platforms.split(",").filter(Boolean) : [],
        postedAt: row?.postedAt || null,
        error: row?.error || null,
        caption: campaignCaption(def.kind, ctx),
        imageUrl: `/og/campaign/${signupId}/${def.kind}.jpg?size=square`,
      };
    });
    const saved = rows.find((r) => r.platforms)?.platforms.split(",").filter(Boolean) ?? [];
    res.setHeader("Cache-Control", "no-store");
    res.json({
      configured: isUploadPostConfigured() && Boolean(profile?.uploadPostUsername),
      connected,
      platforms: saved,
      posts,
    });
  });

  app.put("/api/host/campaign", requireHostSession, async (req, res) => {
    const signupId = Number(req.body?.signupId);
    const signup = await ownSignup(req, res, signupId);
    if (!signup) return;
    const ctx = await campaignContext(signupId);
    if (!ctx) {
      res.status(404).json({ message: "Claim a time slot first." });
      return;
    }
    const kinds = (Array.isArray(req.body?.kinds) ? req.body.kinds : []).filter(isKind);
    const platforms = (Array.isArray(req.body?.platforms) ? req.body.platforms.map(String) : [])
      .filter((p: string) => CAMPAIGN_PLATFORMS.includes(p));
    if (kinds.length > 0) {
      const profile = await storage.getProfileByEmail(signup.email);
      if (!isUploadPostConfigured() || !profile?.uploadPostUsername) {
        res.status(400).json({ message: "Connect a social account on the Integrations tab first." });
        return;
      }
      if (await socialBlocked(signup.email, res)) return;
      if (platforms.length === 0) {
        res.status(400).json({ message: "Pick at least one account to post from." });
        return;
      }
    }
    const schedule = effectiveSchedule(ctx.event, ctx.onAirStart);
    const picks = KINDS.filter((d) => kinds.includes(d.kind)).map((d) => ({
      kind: d.kind,
      platforms,
      scheduledFor: schedule.get(d.kind)!.toISOString(),
    }));
    const rows = await storage.replaceCampaignPlan(signupId, picks);
    res.json({ ok: true, planned: rows.filter((r) => r.status === "planned").length });
  });

  /**
   * Listeners who tapped "Remind me": one email in the hour before the show.
   * The cron runs on the hour, so a 9:30 show is announced at 9:00 and a
   * 9:00 show at 8:00. Claimed before sending; released on a definite
   * rejection so the next pass retries.
   */
  const LISTENER_WINDOW_MS = 65 * 60_000;
  async function runListenerReminders(opts: { dryRun?: boolean } = {}) {
    const now = Date.now();
    const pending = (await storage.listReminders()).filter((r) => !r.remindedAt);
    const out: { id: number; to: string; signupId: number; minutesAway: number; sent: boolean }[] = [];
    if (pending.length === 0) return out;
    const events = await storage.listEvents();
    const radioIds = (await radioOff()) ? await dxEventIds() : [];
    const signupCache = new Map<number, Awaited<ReturnType<typeof storage.getSignupById>>>();
    for (const r of pending) {
      let signup = signupCache.get(r.signupId);
      if (signup === undefined) {
        signup = await storage.getSignupById(r.signupId);
        signupCache.set(r.signupId, signup);
      }
      if (!signup || signup.status === "cancelled") continue;
      // Radio switched off: a show that isn't going on has nothing to announce.
      if (radioIds.includes(signup.eventId)) continue;
      const event = events.find((e) => e.id === signup!.eventId);
      if (!event) continue;
      const blockStart = new Date(new Date(event.startAtUtc).getTime() + signup.slotIndex * event.slotMinutes * 60000);
      const onAir = onAirWindowServer(blockStart, event.onAirMinutes, event.bufferMinutes, event.bufferPosition);
      const ms = onAir.start.getTime() - now;
      // Not yet close, or already on/over: nothing to send this pass.
      if (ms > LISTENER_WINDOW_MS || onAir.end.getTime() < now) continue;
      const minutesAway = Math.max(0, Math.round(ms / 60000));
      if (opts.dryRun) {
        out.push({ id: r.id, to: r.email, signupId: signup.id, minutesAway, sent: false });
        continue;
      }
      if (!(await storage.claimReminder(r.id))) continue;
      const tz = r.timezone || signup.timezone || "America/New_York";
      let sent = false;
      try {
        sent = await sendListenerStartingSoon({
          to: r.email,
          name: r.name,
          podcastName: signup.podcastName,
          hostName: signup.hostName,
          timeLabel: `${formatTimeInZone(onAir.start, tz)} ${zoneAbbrev(onAir.start, tz)}`,
          minutesAway,
          watchUrl: `${PUBLIC_ORIGIN}${event.slug && !event.isFeatured ? `/event/${event.slug}/watch` : "/watch"}`,
          cardUrl: `${PUBLIC_ORIGIN}/agenda?slot=${signup.slotIndex}`,
          youtubeUrl: signup.youtubeUrl || undefined,
        });
        if (!sent) await storage.releaseReminder(r.id);
      } catch (err) {
        console.error(`Listener reminder ${r.id} failed:`, err);
      }
      out.push({ id: r.id, to: r.email, signupId: signup.id, minutesAway, sent });
    }
    return out;
  }

  /** Hourly, from the same cron as the nudges. Claim, post, record. */
  async function runCampaign() {
    const due = await storage.listDueCampaignPosts(new Date().toISOString());
    const out: { id: number; signupId: number; kind: string; ok: boolean; error?: string }[] = [];
    const radioIds = due.length && (await radioOff()) ? await dxEventIds() : [];
    for (const row of due) {
      if (!(await storage.claimCampaignPost(row.id))) continue;
      const ctx = isKind(row.kind) ? await campaignContext(row.signupId) : null;
      // Radio switched off: never post "I'm on MilitaryVoices Radio" from a host's account, now or when it's back.
      if (ctx && radioIds.includes(ctx.signup.eventId)) {
        await storage.finishCampaignPost(row.id, false, "MilitaryVoices Radio is taking a break.");
        out.push({ id: row.id, signupId: row.signupId, kind: row.kind, ok: false, error: "radio off" });
        continue;
      }
      const profile = ctx ? await storage.getProfileByEmail(ctx.signup.email) : undefined;
      if (!ctx || !profile?.uploadPostUsername) {
        await storage.finishCampaignPost(row.id, false, "No connected account to post from.");
        out.push({ id: row.id, signupId: row.signupId, kind: row.kind, ok: false, error: "no account" });
        continue;
      }
      // Nothing to promote once they've been on.
      if (ctx.onAirStart.getTime() < Date.now()) {
        await storage.finishCampaignPost(row.id, false, "The slot had already happened.");
        out.push({ id: row.id, signupId: row.signupId, kind: row.kind, ok: false, error: "slot passed" });
        continue;
      }
      try {
        await publishPhoto({
          username: profile.uploadPostUsername,
          platforms: row.platforms.split(",").filter(Boolean),
          photoUrl: `${PUBLIC_ORIGIN}/og/campaign/${row.signupId}/${row.kind}.jpg?size=square`,
          title: campaignCaption(row.kind as any, ctx),
        });
        await storage.finishCampaignPost(row.id, true);
        out.push({ id: row.id, signupId: row.signupId, kind: row.kind, ok: true });
      } catch (err) {
        const msg = (err as Error).message;
        await storage.finishCampaignPost(row.id, false, msg);
        out.push({ id: row.id, signupId: row.signupId, kind: row.kind, ok: false, error: msg });
      }
    }
    return out;
  }

  app.get("/s/:id", async (req, res) => {
    const id = Number(req.params.id);
    const found = await shareSubject(id);
    if (!found) {
      res.redirect(302, "/agenda");
      return;
    }
    const { signup, event, whenLabel } = found;
    const origin = `${req.protocol}://${req.get("host")}`;
    // A MilitaryVoices Radio booking shares its own page and look, never the Marathon's.
    const dx = event.slug.startsWith("digital-experience");
    const target = dx ? `/radio?show=${signup.id}` : `/agenda?slot=${signup.slotIndex}`;
    const title = `${signup.podcastName} · ${whenLabel}`;
    const desc = dx
      ? (await radioOff()) ? OFF_LINE : `${signup.podcastName}, with ${signup.hostName}, on MilitaryVoices Radio: the voices of veterans, service members, and military families, around the world. Tune in.`
      : `${signup.hostName} is live on ${event.name} for National Military Podcast Day. Tune in, or set a reminder.`;
    const img = dx ? `${origin}/og/radio.jpg?show=${id}&v=2` : `${origin}/og/slot/${id}.jpg`;
    const esc = (v: string) =>
      v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.setHeader("Cache-Control", "public, max-age=300, s-maxage=3600");
    res.end(`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}" />
<meta property="og:type" content="website" />
<meta property="og:site_name" content="MilitaryVoices.io" />
<meta property="og:title" content="${esc(title)}" />
<meta property="og:description" content="${esc(desc)}" />
<meta property="og:url" content="${origin}/s/${id}" />
<meta property="og:image" content="${img}" />
<meta property="og:image:secure_url" content="${img}" />
<meta property="og:image:type" content="image/jpeg" />
<meta property="og:image:width" content="1200" />
<meta property="og:image:height" content="630" />
<meta property="og:image:alt" content="${esc(title)}" />
<meta name="twitter:card" content="summary_large_image" />
<meta name="twitter:title" content="${esc(title)}" />
<meta name="twitter:description" content="${esc(desc)}" />
<meta name="twitter:image" content="${img}" />
<link rel="canonical" href="${origin}${target}" />
<meta http-equiv="refresh" content="0; url=${target}" />
</head>
<body style="margin:0;background:#000741;color:#fff;font:16px/1.5 system-ui,sans-serif">
<div style="max-width:640px;margin:12vh auto;padding:0 24px;text-align:center">
  <p style="opacity:.75">Taking you to the lineup…</p>
  <p><a href="${target}" style="color:#F0A71F;font-weight:600">${esc(signup.podcastName)} — ${esc(whenLabel)}</a></p>
</div>
<script>location.replace(${JSON.stringify(target)});</script>
</body>
</html>`);
  });

  app.get("/sitemap.xml", async (_req, res) => {
    // Always the www address the canonical links name (18 Dec): the bare domain 308s. Home is "/", as its canonical is.
    const origin = SITE;
    // /black-friday (Founding Members 2026) is listed only while the offer is open: it drops out on its own after 11:59 pm ET Sun 29 Nov 2026 (FOUNDING.endsAt).
    // /pricing, /features, /discover, /directory, /for-brands, /help and the help articles: added 18 Dec (Agent Readiness).
    // /platform and /policy dropped: the same pages as / and /privacy, whose canonical links name those two.
    const staticPaths = ["/", "/pricing", "/features", "/discover", "/directory", "/for-brands", "/help", ...HELP_PAGES.map((h) => h.path), "/schedule", "/agenda", "/faq", "/prepare", "/about-us", "/events", "/privacy", "/terms", "/military-travel-benefits", ...(foundingOpen() ? ["/black-friday"] : [])];
    let events: { slug: string }[] = [];
    try {
      events = (await storage.listEvents()).filter((e) => e.slug && e.visible);
    } catch {
      /* a sitemap is worth serving even if the database is having a moment */
    }
    const urls = [
      ...staticPaths.map((p) => ({ loc: `${origin}${p}`, priority: p === "/" ? "1.0" : "0.7" })),
      ...events.flatMap((e) => [
        { loc: `${origin}/event/${e.slug}`, priority: "0.9" },
        { loc: `${origin}/event/${e.slug}/agenda`, priority: "0.6" },
        { loc: `${origin}/event/${e.slug}/schedule`, priority: "0.6" },
      ]),
    ];
    const today = new Date().toISOString().slice(0, 10);
    res.type("application/xml").send(
      `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
        urls
          .map((u) => `  <url><loc>${u.loc}</loc><lastmod>${today}</lastmod><priority>${u.priority}</priority></url>`)
          .join("\n") +
        `\n</urlset>\n`,
    );
  });

  app.get("/robots.txt", (_req, res) => {
    const origin = SITE;
    // The studio, the dashboards and the watch page are either private or
    // meaningless without a session — no reason to spend crawl budget on them.
    // 18 Dec (Agent Readiness): the AI agents are named, so the policy for each is explicit. They share the one
    // group below: every public page is open to them for search and answers, and only the private areas are closed.
    const agents = ["GPTBot", "OAI-SearchBot", "ChatGPT-User", "ClaudeBot", "Claude-User", "Claude-SearchBot", "anthropic-ai", "PerplexityBot", "Perplexity-User", "Google-Extended", "Applebot-Extended", "Bytespider", "CCBot", "meta-externalagent", "Amazonbot", "DuckAssistBot", "MistralAI-User"];
    res.type("text/plain").send(
      [
        "# MilitaryVoices.io: every public page is open to search engines and AI agents.",
        "# Closed: signed-in and link-only areas (dashboards, studios, admin, the API). What we are: /llms.txt",
        "User-agent: *",
        ...agents.map((a) => `User-agent: ${a}`),
        "Allow: /",
        "Disallow: /admin",
        "Disallow: /review",
        "Disallow: /host",
        "Disallow: /dash",
        // /studio and everything under it, but not /studio-platform, a public page (PM, 18 Dec).
        "Disallow: /studio/",
        "Disallow: /studio$",
        "Disallow: /my-studio",
        "Disallow: /watch",
        "Disallow: /api",
        // Military Voices LIVE: productions and client portals are link-only (29 Nov).
        "Disallow: /live/",
        "",
        `Sitemap: ${origin}/sitemap.xml`,
        // Every podcaster's SmartLink, website and episode pages (12 Oct).
        `Sitemap: ${origin}/sitemap-shows.xml`,
        `Sitemap: ${origin}/sitemap-podcast.xml`,
        "",
      ].join("\n"),
    );
  });

  // /llms.txt (18 Dec, Agent Readiness): before the SmartLink route below, which would take "/llms.txt" as a handle.
  registerAgentFiles(app);

  app.get("/api/event", async (req, res) => {
    const slug = typeof req.query.slug === "string" ? req.query.slug : undefined;
    const event = await publicEvent(slug);
    if (!event) {
      // Deliberately uncached. This used to set a 60-second edge cache before
      // it knew the answer, so a few seconds of bad state froze a 404 across
      // the whole edge for a minute — the homepage stayed empty long after
      // the database was correct again.
      noStore(res);
      res.status(404).json({ message: "Event not found" });
      return;
    }
    publicCache(res, 60);
    // A member's event says who's hosting it: their name, show and photo, never their email (24 Nov).
    if (event.kind && event.ownerEmail) {
      const p = await storage.getProfileByEmail(event.ownerEmail).catch(() => undefined);
      res.json({ ...toPublicEvent(event), host: p ? { name: p.hostName, show: p.podcastName, photo: p.photoUrl } : null });
      return;
    }
    res.json(toPublicEvent(event));
  });

  // ---- Public: schedule (privacy-safe signup fields only) -------------------
  // ---- Public: latest episode from a podcaster's RSS feed --------------------
  //      Keyed by signup id so we only ever fetch a feed URL a podcaster gave
  //      us, never an arbitrary URL from the query string.
  const feedCache = new Map<number, { at: number; body: LatestEpisode | null }>();
  const FEED_TTL_MS = 10 * 60 * 1000;

  app.get("/api/signups/:id/latest-episode", async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      res.status(400).json({ message: "Bad id" });
      return;
    }
    const cached = feedCache.get(id);
    if (cached && Date.now() - cached.at < FEED_TTL_MS) {
      publicCache(res, 300);
      res.json(cached.body);
      return;
    }
    const signup = await storage.getSignupById(id);
    const feedUrl = signup?.rssUrl?.trim();
    if (!signup || signup.status === "cancelled" || !feedUrl || !/^https?:\/\//i.test(feedUrl)) {
      publicCache(res, 300);
      res.json(null);
      return;
    }
    let episode: LatestEpisode | null = null;
    try {
      const resolved = await resolveFeedUrl(feedUrl);
      if (!resolved) {
        feedCache.set(id, { at: Date.now(), body: null });
        publicCache(res, 300);
        res.json(null);
        return;
      }
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 6000);
      const feedRes = await fetch(resolved, {
        signal: controller.signal,
        redirect: "follow",
        headers: { "User-Agent": "MilitaryVoices.io/1.0 (+https://www.militaryvoices.io)" },
      });
      clearTimeout(timer);
      if (feedRes.ok) {
        // Only read the head of the feed — the newest item is at the top and
        // some shows publish megabytes of back catalogue.
        const xml = (await feedRes.text()).slice(0, 400_000);
        episode = parseLatestEpisode(xml);
      }
    } catch (err) {
      console.error("RSS fetch failed for signup", id, err);
    }
    feedCache.set(id, { at: Date.now(), body: episode });
    publicCache(res, 300);
    res.json(episode);
  });

  // ---- Public: podcasters with a finished profile (for the homepage spotlight).
  //      No contact info leaves the server.
  app.get("/api/podcasters", async (_req, res) => {
    publicCache(res);
    // A profile whose only booking is parked past the end of the day — the
    // organisers' own eyes-on account — is not a podcaster on the lineup.
    const featured = await storage.getFeaturedEvent();
    const dayLength = Math.floor((featured.durationHours * 60) / featured.slotMinutes);
    const parked = new Set<string>();
    const onDay = new Set<string>();
    for (const sg of await storage.listSignups(featured.id)) {
      if (sg.status === "cancelled") continue;
      (sg.slotIndex < dayLength ? onDay : parked).add(sg.email.trim().toLowerCase());
    }
    const rows = (await storage.listCompleteProfiles()).filter((p) => {
      const e = p.email.trim().toLowerCase();
      return !(parked.has(e) && !onDay.has(e));
    });
    const out: PublicPodcaster[] = rows.map((p) => ({
      id: p.id,
      podcastName: p.podcastName,
      hostName: p.hostName,
      photoUrl: p.photoUrl,
      numPeople: p.numPeople,
      socialLinks: p.socialLinks,
      rssUrl: p.rssUrl,
      youtubeUrl: p.youtubeUrl,
      socialAccounts: p.socialAccounts,
    }));
    res.json(out);
  });

  // ---- The directory ------------------------------------------------------------
  /**
   * Everyone with a directory card: a name and a photo. Podcasters and
   * everyone else — the card is how organizers find people and invite them.
   * Public, so nothing private travels: no email, no phone.
   */
  app.get("/api/directory", async (_req, res) => {
    publicCache(res);
    const featured = await storage.getFeaturedEvent().catch(() => null);
    const onLineup = new Set<string>();
    if (featured) {
      const dayLength = Math.floor((featured.durationHours * 60) / featured.slotMinutes);
      for (const sg of await storage.listSignups(featured.id)) {
        if (sg.status !== "cancelled" && sg.slotIndex < dayLength) onLineup.add(sg.email.trim().toLowerCase());
      }
    }
    // Hidden cards stay out (test seats, people who asked); pinned ones lead,
    // then the lineup, then everyone else in the order they joined.
    const rows = (await storage.listAllProfiles())
      // Brands aren't creators: the directory is the people making the shows.
      .filter((p) => p.hostName.trim() && p.photoUrl.trim() && !p.directoryHidden && !keptOutOfDirectories(p.email) && pathOf(p.interests) !== "brand")
      .sort((a, b) =>
        a.directoryOrder - b.directoryOrder ||
        Number(onLineup.has(b.email.trim().toLowerCase())) - Number(onLineup.has(a.email.trim().toLowerCase())) ||
        a.id - b.id);
    const listen = await listenLinks();
    res.json(
      rows.map((p) => ({
        id: p.id,
        hostName: p.hostName,
        podcastName: p.podcastName,
        photoUrl: p.directoryImage || p.photoUrl,
        branch: p.branch,
        serviceStatus: p.serviceStatus,
        podcaster: isPodcaster(p.interests) && Boolean(p.podcastName.trim()),
        interests: p.interests,
        rssUrl: p.rssUrl,
        youtubeUrl: p.youtubeUrl,
        socialLinks: p.socialLinks,
        socialAccounts: p.socialAccounts,
        ...listen(p),
        onLineup: featured && onLineup.has(p.email.trim().toLowerCase()) ? featured.name.trim() : "",
      })),
    );
  });

  /**
   * Invite somebody from the directory to an event. Organizers only (admins
   * for now). The email points them at the event in their dashboard, where
   * setting up a show for it is how they join.
   */
  app.post("/api/admin/directory/:id/invite", requireAdmin, async (req, res) => {
    const profile = (await storage.listAllProfiles()).find((p) => p.id === Number(req.params.id));
    if (!profile) return res.status(404).json({ message: "No such card." });
    const event = await storage.getEventById(Number(req.body?.eventId));
    if (!event) return res.status(400).json({ message: "Pick an event." });
    const note = String(req.body?.message ?? "").trim().slice(0, 1500);
    const first = profile.hostName.trim().split(/\s+/)[0] || "there";
    const link = `${PUBLIC_ORIGIN}/host/dashboard/events`;
    const when = new Intl.DateTimeFormat("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: "America/New_York" }).format(new Date(event.startAtUtc));
    const text = [
      `${first},`,
      "",
      `We'd love to have you on ${event.name.trim()}, ${when}.`,
      ...(note ? ["", note] : []),
      "",
      `If you're in, sign in and set up your show for it here: ${link}`,
      "",
      "MilitaryVoices.io",
    ].join("\n");
    const paragraphs = text.split(/\n{2,}/).map((para) => `<p>${esc(para).replace(/\n/g, "<br>")}</p>`).join("\n");
    const subject = `An invitation: ${event.name.trim()}`;
    const html = emailShell({ banner: EMAIL_BANNERS.podcasters, eyebrow: `${event.name.trim()} · ${when}`, heading: "You're invited", body: paragraphs, cta: { href: link, label: "Set up your show" } });
    const id = await sendOneOffEmail({ kind: "directory-invite", to: profile.email, subject, html, text });
    if (!id) return res.status(502).json({ message: "The mail provider didn't accept it." });
    try {
      await storage.recordOneOffSend({ eventId: event.id, subject, bodyText: text, sender: "team", banner: "podcasters", email: profile.email, resendId: id });
    } catch (err) {
      console.error("Invite sent but not logged:", err);
    }
    res.json({ ok: true, to: profile.hostName });
  });

  // ---- Admin auth: one-time email code, no shared password ---------------------
  /**
   * Everyone's own studio, empty: a private event of their own (not listed anywhere, owned by them, approved so they run its
   * studio) with a studio and nothing in it. The Marathon's scenes are the event's, not everyone's. Made the first time they open Studio.
   */
  async function ensurePersonalStudio(email: string): Promise<void> {
    const e = email.trim().toLowerCase();
    const have = (await storage.listEvents()).find((x) => x.occasion === "Personal studio" && x.ownerEmail.trim().toLowerCase() === e);
    if (have) { await storage.getOrCreateStudio(have.id); return; }
    const profile = await storage.getProfileByEmail(e);
    const name = (profile?.podcastName || profile?.hostName || e.split("@")[0]).trim();
    const made = await storage.createEvent({
      slug: `studio-${crypto.randomBytes(5).toString("hex")}`, isFeatured: false, visible: false, closed: true,
      name: `${name} studio`, startAtUtc: new Date().toISOString(), durationHours: 24 * 365, slotMinutes: 30,
      occasion: "Personal studio", ownerEmail: e, review: "approved",
    } as never);
    await storage.getOrCreateStudio(made.id);
  }

  const rows2 = (r: unknown) => ((r as { rows?: unknown[] }).rows ?? (r as unknown[]));
  /** May this visitor run the studio console? Admins, and studio hosts signed in as themselves. */
  app.get("/api/host/studio-access", async (req, res) => {
    noStore(res);
    // The admin sign-in is its own cookie and can outlive a switch of account: when someone is signed in as a member, that account decides which studio opens (an old admin cookie from another address doesn't).
    const signedAs = (getSessionEmail(req) ?? "").trim().toLowerCase();
    const adminCookie = getAdminEmail(req);
    const admin = adminCookie && (!signedAs || signedAs === adminCookie.trim().toLowerCase()) ? adminCookie : null;
    const adminOf = await eventAdminEvents(admin);
    const isAdmin = Boolean(admin && ((await storage.isAdminEmail(admin)) || adminOf.length));
    let host = await studioHostEmail(req);
    // A signed-in member with a profile gets a studio of their own, empty, the first time.
    const me = (getSessionEmail(req) ?? "").trim().toLowerCase();
    if (!isAdmin && !host && me && (await storage.getProfileByEmail(me))) {
      // The studio is part of Scale and Pro (and of the post-production package): Growth members are pointed to the plans.
      const paid = rows2(await db.execute(sql`select 1 from postify_subscriptions where lower(email)=${me} and status='active' limit 1`)).length > 0 || (await packageOn(me));
      if (!paid) return res.json({ access: false, signedIn: true, email: me, needsPlan: true });
      await ensurePersonalStudio(me); host = await studioHostEmail(req);
    }
    const email = isAdmin ? admin! : host?.email ?? (getSessionEmail(req) ?? "");
    if (!isAdmin && !host) return res.json({ access: false, signedIn: Boolean(getSessionEmail(req)), email });
    const person = await studioPerson(email);
    // The event whose studio opens: theirs (the featured one when they host several), or the featured one for an admin.
    const featured = (await storage.getFeaturedEvent()).id;
    const eventId = isAdmin ? (adminOf.length && !adminOf.includes(featured) ? adminOf[0] : featured) : host!.events.includes(featured) ? featured : host!.events[0];
    // Their own studio has no team to tell and no "We'll be right back" card to put up.
    const personal = (await storage.getEventById(eventId))?.occasion === "Personal studio";
    res.json({ access: true, role: isAdmin ? "admin" : "studio-host", email, hostEmail: (getSessionEmail(req) ?? "").trim().toLowerCase(), eventId, personal, displayName: person.name, title: person.title, photoUrl: person.photoUrl });
  });

  /** Admin → Team: who are studio hosts. */
  app.get("/api/admin/studio-hosts", requireAdmin, async (req, res) => {
    if ((req as any).studioHost) return res.status(403).json({ message: "Admins only." });
    const eventId = Number(req.query.eventId) || (await storage.getFeaturedEvent()).id;
    const emails = await studioHostEmails(eventId);
    const signups = await storage.listSignups(eventId);
    res.json(await Promise.all(emails.map(async (email) => {
      const sg = signups.find((x) => x.status !== "cancelled" && x.email.trim().toLowerCase() === email);
      const prof = sg ? undefined : await storage.getProfileByEmail(email).catch(() => undefined);
      return { email, name: sg?.hostName.trim() || prof?.hostName?.trim() || "" };
    })));
  });
  app.put("/api/admin/studio-hosts", requireAdmin, async (req, res) => {
    if ((req as any).studioHost) return res.status(403).json({ message: "Admins only." });
    const emails = Array.from(new Set((Array.isArray(req.body?.emails) ? req.body.emails : []).map((e: unknown) => String(e).trim().toLowerCase()).filter((e: string) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)))).slice(0, 50);
    const eventId = Number(req.body?.eventId) || (await storage.getFeaturedEvent()).id;
    await storage.setSetting(studioHostKey(eventId), emails.join(","));
    res.json({ emails });
  });

  /** An event's admins: they run that event in admin and see nothing of the platform. Platform admins manage the list. */
  app.get("/api/admin/event-admins", requireAdmin, async (req, res) => {
    if ((req as any).studioHost || (req as any).eventAdmin) return res.status(403).json({ message: "Admins only." });
    const eventId = Number(req.query.eventId) || (await storage.getFeaturedEvent()).id;
    const emails = await eventAdminEmails(eventId);
    res.json(await Promise.all(emails.map(async (email) => ({ email, name: (await studioPerson(email)).name }))));
  });
  app.put("/api/admin/event-admins", requireAdmin, async (req, res) => {
    if ((req as any).studioHost || (req as any).eventAdmin) return res.status(403).json({ message: "Admins only." });
    const emails = Array.from(new Set((Array.isArray(req.body?.emails) ? req.body.emails : []).map((e: unknown) => String(e).trim().toLowerCase()).filter((e: string) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)))).slice(0, 20);
    const eventId = Number(req.body?.eventId) || (await storage.getFeaturedEvent()).id;
    await storage.setSetting(eventAdminKey(eventId), emails.join(","));
    res.json({ emails });
  });

  app.get("/api/admin/me", async (req, res) => {
    const email = getAdminEmail(req);
    if (!email || !(await storage.isAdminEmail(email))) {
      // An event admin: their own events, and nothing of the platform.
      const adminOf = await eventAdminEvents(email);
      if (email && adminOf.length) {
        const person = await studioPerson(email);
        return res.json({ email, name: person.name, isOwner: false, eventAdmin: true, events: adminOf, displayName: person.name, title: person.title, photoUrl: person.photoUrl });
      }
      // A studio host's console asks this for the avatar: their own card.
      const host = await studioHostEmail(req);
      if (host) {
        const person = await studioPerson(host.email);
        // teamHost: a studio host on a real event (Radio, the Marathon), not only on their own Personal studio. The nav shows the console only then.
        const teamHost = (await Promise.all(host.events.map((id) => storage.getEventById(id)))).some((ev) => ev && ev.occasion !== "Personal studio");
        return res.json({ email: host.email, name: person.name, isOwner: false, studioHost: true, teamHost, displayName: person.name, title: person.title, photoUrl: person.photoUrl });
      }
      res.status(401).json({ message: "Not signed in" });
      return;
    }
    const admins = await storage.listAdmins();
    const me = admins.find((a) => a.email === email);
    const person = await studioPerson(email);
    res.json({ email, name: me?.name ?? "", isOwner: !!me?.isOwner, noFinance: !!me?.noFinance, displayName: person.name, title: person.title, photoUrl: person.photoUrl });
  });

  /**
   * The person behind an admin sign-in, as the studio should show them: their
   * entry on the event team if they have one (name, title, photo), else the
   * admin list's name, else their address.
   */
  async function studioPerson(email: string): Promise<{ name: string; title: string; photoUrl: string }> {
    const e = email.toLowerCase().trim();
    const ev = await storage.getFeaturedEvent().catch(() => null);
    const team = ev ? await storage.listEventTeam(ev.id).catch(() => []) : [];
    const t = team.find((m) => (m.email ?? "").toLowerCase().trim() === e);
    const admin = (await storage.listAdmins()).find((a) => a.email === e);
    // A studio host who isn't on the team list is still a person with a name:
    // their booking or profile has it. The address was a last resort that put
    // "Triadleadershipsolutions" under Enrique's face.
    const sg = !t?.name && !admin?.name && ev ? (await storage.listSignups(ev.id)).find((x) => x.status !== "cancelled" && x.email.trim().toLowerCase() === e) : undefined;
    const prof = !t?.name && !admin?.name ? await storage.getProfileByEmail(e).catch(() => undefined) : undefined;
    const fallback = e.split("@")[0].replace(/[._-]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
    return {
      name: t?.name || admin?.name || sg?.hostName?.trim() || prof?.hostName?.trim() || fallback,
      title: t?.title || "Studio host",
      photoUrl: t?.photoUrl || admin?.photoUrl || prof?.photoUrl || sg?.photoUrl || "",
    };
  }

  /**
   * Who hosts the show: anyone joined as Host, plus the event team's hosts and
   * co-hosts (Riccoh, Jane, Amy) however they came in — by their address, or by
   * name when they typed it into a guest link. Cached a minute, because the
   * console polls the studio every couple of seconds.
   */
  type ShowHosts = { at: number; emails: Set<string>; names: string[]; cohosts: Map<string, number[]>; startMs: number };
  let showHostsCache: ShowHosts | null = null;
  async function showHosts(): Promise<ShowHosts> {
    if (showHostsCache && Date.now() - showHostsCache.at < 60_000) return showHostsCache;
    const ev = await storage.getFeaturedEvent().catch(() => null);
    const team = ev ? await storage.listEventTeam(ev.id).catch(() => []) : [];
    const hosts = team.filter((m) => /host|emcee|mc\b/i.test(m.title) && !/produc|director|crew/i.test(m.title));
    // Co-hosts hold hours at the desk (Amy, 9 to 4): hosts for those hours.
    const cohosts = new Map<string, number[]>();
    for (const c of ev ? await storage.listCohostSlots(ev.id).catch(() => []) : []) {
      const e = c.email.trim().toLowerCase();
      cohosts.set(e, [...(cohosts.get(e) ?? []), c.blockIndex]);
    }
    showHostsCache = {
      at: Date.now(),
      emails: new Set(hosts.map((m) => (m.email ?? "").toLowerCase().trim()).filter(Boolean)),
      names: hosts.map((m) => m.name.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()).filter(Boolean),
      cohosts,
      startMs: ev ? Date.parse(ev.startAtUtc) : NaN,
    };
    return showHostsCache;
  }
  /**
   * A person's picture for when their camera is off: their booking's artwork,
   * then their profile, then their event-team card. Cached five minutes — the
   * console asks for every participant on every poll.
   */
  const photoCache = new Map<string, { at: number; url: string }>();
  async function personPhoto(eventId: number, email: string): Promise<string> {
    const e = email.trim().toLowerCase();
    if (!e) return "";
    const key = `${eventId}:${e}`;
    const hit = photoCache.get(key);
    if (hit && Date.now() - hit.at < 300_000) return hit.url;
    const sg = (await storage.listSignups(eventId).catch(() => [])).find((x) => x.status !== "cancelled" && x.email.trim().toLowerCase() === e);
    const url = sg?.photoUrl
      || (await storage.getProfileByEmail(e).catch(() => undefined))?.photoUrl
      || (await storage.listEventTeam(eventId).catch(() => [])).find((m) => m.email.trim().toLowerCase() === e)?.photoUrl
      || "";
    photoCache.set(key, { at: Date.now(), url });
    return url;
  }

  /** A host of the show — at any hour. The console seats them on the right. */
  function isShowHost(p: StudioParticipantRow, hosts: ShowHosts) {
    const name = p.displayName.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
    const email = p.email.toLowerCase().trim();
    return p.role === "Host" || name === "host" || hosts.emails.has(email) || (name.length > 2 && hosts.names.includes(name)) || hosts.cohosts.has(email);
  }
  /** A host at this moment: the main hosts always, a co-host only in their own hours. */
  function isHostAt(p: StudioParticipantRow, hosts: ShowHosts, atUtc: string) {
    if (!isShowHost(p, hosts)) return false;
    const blocks = hosts.cohosts.get(p.email.toLowerCase().trim());
    const name = p.displayName.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
    const main = p.role === "Host" || name === "host" || hosts.emails.has(p.email.toLowerCase().trim()) || hosts.names.includes(name);
    if (main || !blocks) return true;
    const at = Date.parse(atUtc);
    if (!Number.isFinite(at) || !Number.isFinite(hosts.startMs)) return false;
    return blocks.includes(Math.floor((at - hosts.startMs) / (COHOST_BLOCK_MINUTES * 60_000)));
  }

  app.post("/api/admin/request-code", async (req, res) => {
    const email = String(req.body?.email || "").trim().toLowerCase();
    if (!email || !email.includes("@")) {
      res.status(400).json({ message: "Enter a valid email" });
      return;
    }
    // Always answer the same way so this can't be used to probe who's an admin.
    if ((await storage.isAdminEmail(email)) || (await eventAdminEvents(email)).length) {
      const code = crypto.randomInt(100000, 1000000).toString();
      const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();
      await storage.supersedeLoginTokens(`admin:${email}`);
      await storage.createLoginToken(`admin:${email}`, code, expiresAt);
      if (!process.env.RESEND_API_KEY && process.env.NODE_ENV !== "production") {
        console.log(`[dev] ADMIN login code for ${email}: ${code}`);
      }
      await sendLoginCodeEmail({ to: email, code });
    } else {
      console.warn(`Admin sign-in attempted for non-admin email: ${email}`);
    }
    res.json({ ok: true, message: "If that email is on the admin list, a code is on its way." });
  });

  app.post("/api/admin/verify-code", async (req, res) => {
    const email = String(req.body?.email || "").trim().toLowerCase();
    const code = String(req.body?.code || "").trim();
    if (!email || !code) {
      res.status(400).json({ message: "Enter your email and the code" });
      return;
    }
    const row = await storage.getLoginToken(`admin:${email}`, code);
    if (!row || row.usedAt || new Date(row.expiresAt).getTime() < Date.now() || !((await storage.isAdminEmail(email)) || (await eventAdminEvents(email)).length)) {
      res.status(401).json({ message: "That code is invalid or expired. Request a new one." });
      return;
    }
    await storage.markLoginTokenUsed(row.id);
    setAdminCookie(res, email);
    res.json({ ok: true, email });
  });

  app.post("/api/admin/logout", (_req, res) => {
    clearAdminCookie(res);
    res.json({ ok: true });
  });

  // ---- Admin: team members ------------------------------------------------------
  app.get("/api/admin/team", requireAdmin, async (_req, res) => {
    res.json(await storage.listAdmins());
  });

  app.post("/api/admin/team", requireAdmin, async (req, res) => {
    const email = String(req.body?.email || "").trim().toLowerCase();
    const name = String(req.body?.name || "").trim();
    if (!email || !email.includes("@")) {
      res.status(400).json({ message: "Enter a valid email" });
      return;
    }
    const created = await storage.addAdmin(email, name);
    res.status(201).json(created);
  });

  app.delete("/api/admin/team/:id", requireAdmin, async (req, res) => {
    const result = await storage.removeAdmin(Number(req.params.id));
    if (!result.removed) {
      res.status(400).json({ message: result.reason ?? "Couldn't remove that teammate." });
      return;
    }
    res.json({ ok: true });
  });

  // ---- Public: sponsor logos ("Friends of the Marathon") ----------------------
  app.get("/api/sponsors", async (_req, res) => {
    publicCache(res, 60);
    // Master switch: off by default until there's something worth showing.
    if ((await storage.getSetting("sponsorsVisible")) !== "true") {
      res.json([]);
      return;
    }
    // The homepage strip is the live-site event's sponsors (legacy rows count as its).
    const featured = await storage.getFeaturedEvent();
    const rows = await storage.listSponsors(true, [featured.id, 0]);
    const out: PublicSponsor[] = rows.map((r) => ({ id: r.id, name: r.name, url: r.url, logoUrl: r.logoUrl, sortOrder: r.sortOrder, tier: r.tier }));
    res.json(out);
  });

  // ---- Public: "become a sponsor" form ------------------------------------------
  /**
   * The packages, for the public pitch.
   *
   * Active ones only, and the sold count is deliberately not here: how many
   * are left is a negotiating position, not a fact a prospect needs before
   * they have spoken to anyone.
   */
  app.get("/api/sponsor-packages", async (req, res) => {
    const featured = await storage.getFeaturedEvent();
    const eventId = Number(req.query.eventId) || featured.id;
    const rows = await storage.listSponsorPackages(eventId);
    publicCache(res, 60);
    // Sold and slots are public: the sponsor page says how many are left.
    res.json(
      rows
        .filter((p) => p.active)
        .map((p) => ({ id: p.id, name: p.name, price: p.price, tier: p.tier, description: p.description, slots: p.totalSlots, sold: p.sold })),
    );
  });

  app.post("/api/sponsor-inquiries", async (req, res) => {
    const parsed = insertSponsorInquirySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ message: fromError(parsed.error).toString() });
      return;
    }
    if (!(await requireHuman(req, res))) return;
    // The name is copied in, not looked up later: the package can be renamed
    // or retired, and the enquiry has to keep saying what was on the page when
    // they read it. An id that no longer resolves is not a record of anything.
    let packageName = "";
    let checkoutUrl = "";
    if (parsed.data.packageId) {
      const featured = await storage.getFeaturedEvent();
      const pack = (await storage.listSponsorPackages(featured.id)).find((p) => p.id === parsed.data.packageId);
      if (pack) {
        packageName = `${pack.name}${pack.price ? ` · $${pack.price.toLocaleString()}` : ""}`;
        checkoutUrl = pack.checkoutUrl ?? "";
      }
    }
    const created = await storage.createSponsorInquiry({ ...parsed.data, packageName });
    // Send before responding: see the note on /api/reminders. Work started
    // after the response is flushed is not guaranteed to run on serverless.
    try {
      const admins = await storage.listAdmins();
      await sendSponsorInquiryEmail({
        to: admins.map((a) => a.email),
        name: parsed.data.name,
        company: parsed.data.company ?? "",
        email: parsed.data.email,
        phone: parsed.data.phone ?? "",
        message: packageName
          ? `Interested in: ${packageName}\n\n${parsed.data.message ?? ""}`.trim()
          : parsed.data.message ?? "",
      });
    } catch (err) {
      console.error("Failed to send sponsor inquiry email:", err);
    }

    // Their own copy, with the way to pay in it. Before the response for the
    // same reason as the alert above: work started after the response is
    // flushed is not guaranteed to run on serverless.
    try {
      await sendSponsorThanksEmail({ to: parsed.data.email, name: parsed.data.name, packageName, checkoutUrl });
    } catch (err) {
      console.error("Failed to send the sponsor thank-you:", err);
    }

    // The link comes back on the response too, so the dialog can show it at
    // once. Somebody who has just decided should not have to go and find an
    // email to act on it.
    res.status(201).json({ id: created.id, checkoutUrl, packageName });
  });

  app.get("/api/admin/sponsor-inquiries", requireAdmin, async (_req, res) => {
    res.json(await storage.listSponsorInquiries());
  });

  app.patch("/api/admin/sponsor-inquiries/:id", requireAdmin, async (req, res) => {
    await storage.setSponsorInquiryHandled(Number(req.params.id), !!req.body?.handled);
    res.json({ ok: true });
  });

  // ---- Show-day material ----------------------------------------------------
  //      Uploads go to their own Supabase bucket; anything too big for a
  //      request body can be handed over as a link instead.
  const assetUpload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 50 * 1024 * 1024 },
  });

  app.get("/api/host/assets", requireHostSession, async (req, res) => {
    const email = (req as any).hostEmail as string;
    res.json(await storage.listAssetsByEmail(email));
  });

  /**
   * A URL the browser uploads to directly, for anything too big for a request
   * body — which a pre-recorded episode always is. The bytes never touch this
   * function; it only hands out the signed URL and, afterwards, records where
   * the file landed.
   */
  /**
   * The fallback door for a podcaster's file.
   *
   * The direct PUT to storage has never worked from a browser — the bucket
   * has no CORS policy — so until it is opened, intros, outros and images
   * come through here. Capped well under what a function body will carry; a
   * pre-recorded episode is too big for this and still needs the bucket.
   */
  app.post(
    "/api/host/assets/upload",
    requireHostSession,
    express.raw({ type: "*/*", limit: "80mb" }),
    async (req, res) => {
      const name = String(req.query.fileName ?? "file").replace(/[^a-zA-Z0-9._-]/g, "_").slice(-80);
      const body = req.body as Buffer;
      if (!Buffer.isBuffer(body) || body.length === 0) return res.status(400).json({ message: "No file arrived." });
      const key = `show-assets/${Date.now()}-${crypto.randomBytes(6).toString("hex")}-${name}`;
      try {
        await putRecordingObject(key, body, String(req.get("content-type") || "application/octet-stream").split(";")[0]);
        res.json({ storageKey: key, sizeBytes: body.length });
      } catch (err) {
        console.error("Proxied asset upload failed:", err);
        res.status(502).json({ message: "Storage refused the file. Try again in a moment." });
      }
    },
  );

  app.post("/api/host/assets/upload-url", requireHostSession, async (req, res) => {
    const name = String(req.body?.fileName ?? "file").replace(/[^a-zA-Z0-9._-]/g, "_").slice(-80);
    const key = `show-assets/${Date.now()}-${crypto.randomBytes(6).toString("hex")}-${name}`;
    try {
      // R2, not Supabase. Supabase caps objects at 48MB across the whole
      // project — the bucket asks for more and is refused — and a
      // pre-recorded episode is several times that. Recordings have always
      // gone to R2 for exactly this reason.
      res.json({ uploadUrl: signedRecordingUpload(key), storageKey: key });
    } catch (err) {
      console.error("Could not sign an asset upload:", err);
      res.status(502).json({ message: "Couldn't start the upload. Try again in a moment." });
    }
  });

  // Big files go up in parts (client/src/lib/upload.ts): start, sign parts
  // as they're needed, finish. Same show-assets/ keys as a single PUT, so
  // everything downstream is unchanged.
  const MULTIPART_KEY = /^show-assets\/[\w.-]+$/;
  app.post("/api/host/uploads/multipart/start", requireHostSession, async (req, res) => {
    const name = String(req.body?.fileName ?? "file").replace(/[^a-zA-Z0-9._-]/g, "_").slice(-80);
    const key = `show-assets/${Date.now()}-${crypto.randomBytes(6).toString("hex")}-${name}`;
    try {
      const uploadId = await startMultipart(key, String(req.body?.contentType || "video/mp4").slice(0, 100));
      res.json({ storageKey: key, uploadId });
    } catch (err) {
      console.error("Could not start a multipart upload:", err);
      res.status(502).json({ message: "Couldn't start the upload. Try again in a moment." });
    }
  });
  app.post("/api/host/uploads/multipart/parts", requireHostSession, (req, res) => {
    const key = String(req.body?.storageKey ?? "");
    const uploadId = String(req.body?.uploadId ?? "");
    const parts = (Array.isArray(req.body?.parts) ? req.body.parts : []).map(Number).filter((n: number) => Number.isInteger(n) && n >= 1 && n <= 10_000).slice(0, 50);
    if (!MULTIPART_KEY.test(key) || !uploadId || !parts.length) return res.status(400).json({ message: "That upload didn't come through." });
    res.json({ urls: Object.fromEntries(parts.map((n: number) => [n, signedPartUrl(key, uploadId, n)])) });
  });
  app.post("/api/host/uploads/multipart/complete", requireHostSession, async (req, res) => {
    const key = String(req.body?.storageKey ?? "");
    const uploadId = String(req.body?.uploadId ?? "");
    const parts = (Array.isArray(req.body?.parts) ? req.body.parts : [])
      .map((p: { partNumber?: unknown; etag?: unknown }) => ({ partNumber: Number(p?.partNumber), etag: String(p?.etag ?? "") }))
      .filter((p: { partNumber: number; etag: string }) => Number.isInteger(p.partNumber) && p.partNumber >= 1 && p.etag);
    if (!MULTIPART_KEY.test(key) || !uploadId || !parts.length) return res.status(400).json({ message: "That upload didn't come through." });
    try {
      await completeMultipart(key, uploadId, parts);
      res.json({ storageKey: key });
    } catch (err) {
      console.error("Could not finish a multipart upload:", err);
      res.status(502).json({ message: (err as Error).message });
    }
  });
  app.post("/api/host/uploads/multipart/abort", requireHostSession, async (req, res) => {
    const key = String(req.body?.storageKey ?? "");
    const uploadId = String(req.body?.uploadId ?? "");
    if (MULTIPART_KEY.test(key) && uploadId) await abortMultipart(key, uploadId);
    res.json({ ok: true });
  });

  /**
   * A permanent link to a file that only has temporary ones.
   *
   * R2 is private and its signatures expire, so the URL stored on the row
   * cannot be a signed one — it would work for two hours and then rot. This
   * redirects to a freshly signed link each time, which means every existing
   * consumer keeps treating fileUrl as an ordinary href.
   */
  /**
   * Show media, for anyone watching.
   *
   * /api/assets/:id/file is admin-or-owner, which is right for a podcaster's
   * own files and wrong for the thing being broadcast: the stage plays from
   * the public watch page and from a headless browser doing the egress
   * composite, and neither carries a cookie. An episode that 403s at 9am
   * because nobody was signed in is not a security win.
   *
   * Narrow on purpose. House-owned only, studio/ prefix only, redirect only —
   * so it can reach the four pre-recorded episodes and nothing a podcaster
   * uploaded to their own profile.
   */
  // "/api/studio/media/12.mp3" too: the stage plays an address ending in an
  // audio extension as an audio episode (the card and equalizer), not a black frame.
  app.get("/api/studio/media/:id", async (req, res) => {
    const asset = await storage.getAsset(parseInt(req.params.id, 10));
    if (!asset?.storageKey || !isHouse(asset.email) || !asset.storageKey.startsWith("studio/")) {
      res.status(404).json({ message: "No such file." });
      return;
    }
    try {
      res.redirect(302, await signedRecordingUrl(asset.storageKey, 6 * 3600));
    } catch (err) {
      console.error("Could not sign studio media:", err);
      res.status(502).json({ message: "Couldn't open that file." });
    }
  });

  app.get("/api/assets/:id/file", async (req, res) => {
    const asset = await storage.getAsset(Number(req.params.id));
    if (!asset?.storageKey) {
      res.status(404).json({ message: "No such file." });
      return;
    }
    // The old Supabase bucket was public, so this is stricter than what it
    // replaces: the podcaster it belongs to, or somebody on the crew.
    const sessionEmail = (getSessionEmail(req) ?? "").trim().toLowerCase();
    const adminEmail = getAdminEmail(req);
    const allowed =
      (sessionEmail && sessionEmail === asset.email.trim().toLowerCase()) ||
      (adminEmail && (await storage.isAdminEmail(adminEmail)));
    if (!allowed) {
      res.status(403).json({ message: "Sign in to open this file." });
      return;
    }
    try {
      noStore(res);
      res.redirect(302, await signedRecordingUrl(asset.storageKey, 3600));
    } catch (err) {
      console.error("Could not sign an asset for download:", err);
      res.status(502).json({ message: "Couldn't open that file." });
    }
  });

  app.post(
    "/api/host/assets",
    requireHostSession,
    (req, res, next) => {
      assetUpload.single("file")(req, res, (err: any) => {
        if (err) {
          const tooBig = err?.code === "LIMIT_FILE_SIZE";
          res.status(400).json({
            message: tooBig
              ? "That file is over 50MB. Upload a smaller version, or paste a link to it instead."
              : err.message || "Couldn't accept that file.",
          });
          return;
        }
        next();
      });
    },
    async (req, res) => {
      const email = (req as any).hostEmail as string;
      const body = req.body as Record<string, string>;
      const kind = (ASSET_KINDS as readonly string[]).includes(body.kind) ? body.kind : "Other";
      const label = (body.label ?? "").trim().slice(0, 120);
      const linkUrl = (body.linkUrl ?? "").trim();
      // Set when the browser uploaded straight to storage and is now telling
      // us where it put it. Only our own bucket is accepted — this field
      // writes a URL we will later play on air, so it cannot be an arbitrary
      // address somebody posts here.
      const uploadedUrl = (body.uploadedUrl ?? "").trim();
      const fromOurBucket =
        uploadedUrl &&
        /^https:\/\/[a-z0-9-]+\.supabase\.co\/storage\/v1\/object\/public\/show-assets\//i.test(uploadedUrl);

      if (uploadedUrl && !fromOurBucket) {
        res.status(400).json({ message: "That upload didn't come from us. Try again." });
        return;
      }
      if (!req.file && !linkUrl && !fromOurBucket) {
        res.status(400).json({ message: "Choose a file first." });
        return;
      }
      if (linkUrl && !/^https?:\/\//i.test(linkUrl)) {
        res.status(400).json({ message: "That link needs to start with http:// or https://" });
        return;
      }

      // The browser uploaded straight to R2 and is telling us the key. Only
      // our own prefix is accepted: this value decides what the studio plays
      // on air, so it cannot be an arbitrary path somebody posts here.
      const storageKey = String(body.storageKey ?? "").trim();
      const fromR2 = /^show-assets\/[A-Za-z0-9._\-]+$/.test(storageKey);
      if (storageKey && !fromR2) {
        res.status(400).json({ message: "That upload didn't come from us. Try again." });
        return;
      }
      if (!req.file && !linkUrl && !fromOurBucket && !fromR2) {
        res.status(400).json({ message: "Choose a file first." });
        return;
      }

      let fileUrl = fromOurBucket ? uploadedUrl : "";
      let fileName = fromOurBucket || fromR2 ? String(body.fileName ?? "").slice(0, 200) : "";
      let sizeBytes = fromOurBucket || fromR2 ? Number(body.sizeBytes) || 0 : 0;
      if (req.file) {
        const safe = req.file.originalname.replace(/[^a-zA-Z0-9._-]/g, "_").slice(-80);
        const key = `${Date.now()}-${crypto.randomBytes(6).toString("hex")}-${safe}`;
        try {
          fileUrl = await uploadShowAsset(key, req.file.buffer, req.file.mimetype || "application/octet-stream");
        } catch (err) {
          console.error("Show asset upload failed:", err);
          res.status(502).json({ message: "Upload failed. Try again, or paste a link instead." });
          return;
        }
        fileName = req.file.originalname;
        sizeBytes = req.file.size;
      }

      const created = await storage.createAsset({
        email, kind, label, fileUrl, storageKey: fromR2 ? storageKey : "", linkUrl, fileName, sizeBytes, durationSeconds: 0,
      });
      // The link needs the row's own id, so it is set the moment there is one.
      if (fromR2) {
        const href = `/api/assets/${created.id}/file`;
        await storage.setAssetFileUrl(created.id, href);
        created.fileUrl = href;
      }
      res.status(201).json(created);
    },
  );

  // ---- Bring your own encoder ---------------------------------------------------
  //      Some podcasters run OBS or StreamYard with three cameras and a
  //      soundboard and won't give that up for a web page. We hand them an
  //      RTMP URL and key instead; their feed arrives in the room as an
  //      ordinary participant and the producer promotes them like anyone else.
  /**
   * Where a host's encoder feeds. A LIVE stage: its own studio (Packet B). No stage, events:explicit:ingress off: the
   * featured event's first studio, as before (counted as a fallback). On (Track R, R-C): the event the request names,
   * else the MV event on now that they're confirmed for; neither → 400 "Pick an event". null: the stage has no studio.
   */
  async function ingressWhere(req: Request, email: string): Promise<StageStudio | null> {
    const stageId = Number(req.body?.stageId ?? req.query.stageId) || 0;
    if (stageId > 0) return studioForStage(stageId);
    const explicit = await explicitOn("ingress");
    const event = await eventFor(req, "ingress", explicit ? () => ownMvEventToday(email) : undefined);
    return { event, studio: await storage.getOrCreateStudio(event.id), stageId: null };
  }
  /** The MV event on now (Radio's days included) with a confirmed booking for this email, if any. */
  async function ownMvEventToday(email: string): Promise<number | null> {
    for (const e of await listMvEvents()) {
      for (const d of e.days ?? [e]) {
        if (d.status !== "live") continue;
        if ((await storage.listSignups(d.id)).some((sg) => sg.email.toLowerCase().trim() === email && sg.status === "confirmed")) return d.id;
      }
    }
    return null;
  }
  /** Their encoder key: any of theirs with no stage and the switch off (as before), else the one in that studio. */
  async function ingressFor(req: Request, email: string): Promise<IngressRow | undefined> {
    const stageId = Number(req.body?.stageId ?? req.query.stageId) || 0;
    if (!stageId && !(await explicitOn("ingress"))) {
      const row = await storage.getIngressByEmail(email);
      // Never hand the featured path a key that feeds a LIVE stage's room.
      const staged = row ? new Set((await stageStudios().catch(() => [])).map((s) => s.studio.id)) : null;
      if (!row || !staged?.has(row.studioId)) return row;
      const featured = (await studioForStage())!;
      return (await storage.listIngresses(featured.event.id)).find((r) => r.ownerEmail === email && !staged.has(r.studioId));
    }
    const where = await ingressWhere(req, email);
    if (!where) return undefined;
    return (await storage.listIngresses(where.event.id)).find((r) => r.studioId === where.studio.id && r.ownerEmail === email);
  }
  app.get("/api/host/ingress", requireHostSession, async (req, res) => {
    noStore(res);
    if (!isLiveKitConfigured()) {
      res.json({ configured: false });
      return;
    }
    const email = (getSessionEmail(req) ?? "").toLowerCase().trim();
    let row: IngressRow | undefined;
    try {
      row = await ingressFor(req, email);
    } catch (err) {
      const pick = eventPickStatus(err);
      if (pick) return res.status(pick.status).json({ message: pick.message });
      throw err;
    }
    // Their own key, for their own encoder — this one they're meant to see.
    res.json({
      configured: true,
      ingress: row ? { id: row.id, url: row.url, streamKey: row.streamKey, displayName: row.displayName } : null,
    });
  });

  app.post("/api/host/ingress", requireHostSession, async (req, res) => {
    if (!isLiveKitConfigured()) {
      res.status(503).json({ message: "The studio isn't switched on for this event yet." });
      return;
    }
    const email = (getSessionEmail(req) ?? "").toLowerCase().trim();
    let where: StageStudio | null;
    let existing: IngressRow | undefined;
    try {
      where = await ingressWhere(req, email);
      existing = where ? await ingressFor(req, email) : undefined;
    } catch (err) {
      const pick = eventPickStatus(err);
      if (pick) return res.status(pick.status).json({ message: pick.message });
      throw err;
    }
    if (!where) {
      res.status(404).json({ message: "That stage has no studio yet." });
      return;
    }
    if (existing) {
      res.json({ id: existing.id, url: existing.url, streamKey: existing.streamKey, displayName: existing.displayName });
      return;
    }
    const { event, studio } = where;
    const profile = await storage.getProfileByEmail(email);
    const mySignup = (await storage.listSignups(event.id)).find(
      (sg) => sg.email.toLowerCase().trim() === email && sg.status === "confirmed",
    );
    const displayName = mySignup?.hostName || profile?.hostName || email.split("@")[0];
    const identity = `rtmp-${mySignup?.id ?? email.replace(/[^a-z0-9]/gi, "").slice(0, 20)}`;

    try {
      const cred = await createRtmpIngress({ room: roomName(studio.id), identity, name: displayName });
      const row = await storage.createIngressRow({
        eventId: event.id,
        studioId: studio.id,
        signupId: mySignup?.id ?? null,
        ownerEmail: email,
        ingressId: cred.ingressId,
        participantIdentity: identity,
        displayName,
        url: cred.url,
        streamKey: cred.streamKey,
      });
      res.status(201).json({ id: row.id, url: row.url, streamKey: row.streamKey, displayName: row.displayName });
    } catch (err: any) {
      console.error("Couldn't create an ingress:", err);
      res.status(502).json({ message: err?.message ?? "Couldn't set that up right now." });
    }
  });

  /** Regenerating is delete-then-create: a leaked key should stop working. */
  app.delete("/api/host/ingress", requireHostSession, async (req, res) => {
    const email = (getSessionEmail(req) ?? "").toLowerCase().trim();
    let row: IngressRow | undefined;
    try {
      row = await ingressFor(req, email);
    } catch (err) {
      const pick = eventPickStatus(err);
      if (pick) return res.status(pick.status).json({ message: pick.message });
      throw err;
    }
    if (!row) {
      res.json({ ok: true });
      return;
    }
    await deleteIngress(row.ingressId).catch(() => {});
    await storage.deleteIngressRow(row.id);
    res.json({ ok: true });
  });

  app.get("/api/admin/ingress", requireAdmin, async (req, res) => {
    noStore(res);
    let eventId: number;
    try {
      eventId = (await eventFor(req, "ingress")).id;
    } catch (err) {
      const pick = eventPickStatus(err);
      if (pick) return res.status(pick.status).json({ message: pick.message });
      throw err;
    }
    const rows = await storage.listIngresses(eventId);
    // Whether anything is actually arriving, straight from LiveKit.
    let statuses = new Map<string, string>();
    if (isLiveKitConfigured() && rows.length) {
      try {
        const studio = await storage.getOrCreateStudio(eventId);
        for (const i of await listIngressForRoom(roomName(studio.id))) {
          statuses.set(i.ingressId, i.state?.status !== undefined ? String(i.state.status) : "");
        }
      } catch {
        /* if LiveKit is unreachable we still list what we issued */
      }
    }
    res.json(
      rows.map((r) => ({
        id: r.id,
        signupId: r.signupId,
        ownerEmail: r.ownerEmail,
        displayName: r.displayName,
        url: r.url,
        keyHint: r.streamKey ? `••••${r.streamKey.slice(-4)}` : "",
        status: statuses.get(r.ingressId) ?? "",
      })),
    );
  });

  app.delete("/api/admin/ingress/:id", requireAdmin, async (req, res) => {
    const row = await storage.getIngressRow(Number(req.params.id));
    if (row) {
      await deleteIngress(row.ingressId).catch(() => {});
      await storage.deleteIngressRow(row.id);
    }
    res.json({ ok: true });
  });

  // ---- A podcaster's own YouTube ------------------------------------------------
  //      Connect once, and at their slot we open a broadcast on their channel
  //      rather than asking them to find a stream key.
  //
  //      The callback is on militaryvoices.ai since 22 Nov 2026 (Andrew added it to the Google client for the
  //      verification submission). The old militaryvoice.ai one still works, and still hands on to the site's own
  //      domain, where the podcaster's session cookie lives. YOUTUBE_CALLBACK_ORIGIN overrides it.
  const YOUTUBE_CALLBACK = `${(process.env.YOUTUBE_CALLBACK_ORIGIN || "https://www.militaryvoices.ai").replace(/\/+$/, "")}/api/youtube/callback`;
  function youtubeRedirect(req: Request): string {
    const host = req.get("host") ?? "";
    // Local and preview runs keep their own callback. The site moved to .io on 9 Dec; Google still has only .ai.
    return /militaryvoices?\.(ai|io)$/.test(host) ? YOUTUBE_CALLBACK : `${req.protocol}://${host}/api/youtube/callback`;
  }

  /** A live access token, refreshed if the cached one has aged out. */
  async function youtubeToken(email: string): Promise<string | null> {
    if (!YOUTUBE_OAUTH) return null;
    const acct = await storage.getYoutubeAccount(email);
    if (!acct) return null;
    const stillGood = acct.accessToken && acct.expiresAt && new Date(acct.expiresAt).getTime() > Date.now() + 60_000;
    if (stillGood) return acct.accessToken;
    try {
      const t = await refreshAccessToken(acct.refreshToken);
      await storage.upsertYoutubeAccount(email, {
        refreshToken: acct.refreshToken,
        accessToken: t.access_token,
        expiresAt: new Date(Date.now() + t.expires_in * 1000).toISOString(),
      });
      return t.access_token;
    } catch (err) {
      console.error("YouTube refresh failed for", email, err);
      return null;
    }
  }

  app.get("/api/host/youtube", requireHostSession, async (req, res) => {
    noStore(res);
    const email = (getSessionEmail(req) ?? "").toLowerCase().trim();
    const acct = await storage.getYoutubeAccount(email);
    // A saved stream key counts as connected: that's the way in now (22 Nov 2026).
    const key = await getYoutubeKey(email);
    res.json({
      configured: isYoutubeConfigured() && YOUTUBE_OAUTH,
      connected: Boolean(acct) || !!key,
      streamKey: !!key,
      channelTitle: acct?.channelTitle ?? "",
      scope: acct?.scope ?? "segment",
    });
  });

  /**
   * Their segment, or the whole show, on their channel.
   *
   * "Segment" needs nothing now: the producer opens a broadcast on their
   * channel when their slot comes up. "Show" is a destination on the house
   * broadcast, so it is opened here — a broadcast scheduled for the event's
   * start, bound to a stream, and its ingest filed as a whole-day destination
   * that the day's egress picks up with the others. Switching back removes
   * that destination; the scheduled broadcast on their channel simply never
   * starts.
   */
  app.patch("/api/host/youtube", requireHostSession, async (req, res) => {
    const email = (getSessionEmail(req) ?? "").toLowerCase().trim();
    const scope = req.body?.scope === "show" ? "show" : req.body?.scope === "segment" ? "segment" : null;
    if (!scope) return res.status(400).json({ message: "Segment or show." });
    const acct = await storage.getYoutubeAccount(email);
    if (!acct) return res.status(409).json({ message: "Connect YouTube first." });
    const event = await storage.getFeaturedEvent();
    const mine = (await storage.listDestinations(event.id)).filter(
      (d) => d.platform === "youtube" && !d.signupId && d.ownerEmail.toLowerCase() === email,
    );
    if (scope === "show" && mine.length === 0) {
      const token = await youtubeToken(email);
      if (!token) return res.status(409).json({ message: "YouTube isn't answering for your channel — reconnect it and try again." });
      try {
        const b = await createBroadcast(token, {
          title: event.name,
          description: `${event.tagline || event.name} — live from MilitaryVoices.io, the whole day.`,
          startAtIso: event.startAtUtc,
        });
        await storage.createDestination(event.id, email, {
          platform: "youtube",
          label: `${acct.channelTitle || email} · whole show`,
          rtmpUrl: b.ingestAddress,
          streamKey: b.streamName,
          enabled: true,
        });
      } catch (err: any) {
        console.error("Couldn't open a whole-show broadcast:", err);
        return res.status(502).json({ message: err?.message ?? "YouTube wouldn't open the broadcast. Is live streaming enabled on your channel?" });
      }
    }
    if (scope === "segment") for (const d of mine) await storage.deleteDestination(d.id);
    await storage.upsertYoutubeAccount(email, { refreshToken: acct.refreshToken, scope });
    res.json({ ok: true, scope });
  });

  app.get("/api/host/youtube/start", requireHostSession, async (req, res) => {
    if (!isYoutubeConfigured() || !YOUTUBE_OAUTH) {
      res.status(503).json({ message: "YouTube connecting isn't switched on yet." });
      return;
    }
    const email = (getSessionEmail(req) ?? "").toLowerCase().trim();
    // The session cookie won't survive Google's redirect chain reliably, so the
    // address rides along in state and is checked against the session on return.
    // Where they come back to: Integrations (default) or the studio's Go live.
    const then = req.query.then === "studio" ? "studio" : "integrations";
    res.redirect(consentUrl(youtubeRedirect(req), Buffer.from(`${email}\n${then}`).toString("base64url")));
  });

  /**
   * The same connection, run by an admin for a podcaster who is stuck — with
   * the podcaster's Google account signed in on this browser, by agreement.
   * The address rides in state with an admin marker; the callback checks the
   * admin cookie instead of the podcaster's session, and files the channel
   * under the podcaster's email as if they had done it.
   */
  app.get("/api/admin/youtube/start", requireAdmin, async (req, res) => {
    if (!isYoutubeConfigured() || !YOUTUBE_OAUTH) return res.status(503).json({ message: "YouTube connecting isn't switched on yet." });
    const email = String(req.query.email ?? "").toLowerCase().trim();
    if (!email.includes("@")) return res.status(400).json({ message: "Which podcaster?" });
    res.redirect(consentUrl(youtubeRedirect(req), Buffer.from(`admin:${email}`).toString("base64url")));
  });

  /**
   * The studio's own YouTube, no stream key: an admin connects a channel with
   * Google (it lands back in the studio), then "Add YouTube" opens a live
   * broadcast on it and files that as a house destination. Only channels an
   * admin connected are offered: never a podcaster's.
   */
  app.get("/api/admin/youtube/connect-studio", requireAdmin, async (req, res) => {
    if (!isYoutubeConfigured() || !YOUTUBE_OAUTH) return res.status(503).json({ message: "YouTube connecting isn't switched on yet." });
    const email = (getAdminEmail(req) ?? "").toLowerCase().trim();
    if (!email) return res.status(401).json({ message: "Sign in again." });
    res.redirect(consentUrl(youtubeRedirect(req), Buffer.from(`admin:${email}`).toString("base64url")));
  });
  const adminChannels = async () => {
    const admins = new Set((await storage.listAdmins()).map((a) => a.email.trim().toLowerCase()));
    return (await storage.listYoutubeAccounts()).filter((a) => a.channelId && admins.has(a.email.trim().toLowerCase()));
  };
  // System health: the studio's YouTube channels still sign in and whether each is live right now;
  // and every podcaster's connected channel still signs in (their slot goes out on it).
  addHealthCheck({
    key: "youtube-live", db: true, name: "YouTube live (studio channels)", group: "Social and podcasts", powers: "The Marathon going out on YouTube",
    run: async () => {
      if (!isYoutubeConfigured()) return { state: "off", detail: "Not set up (GOOGLE_CLIENT_ID)" };
      if (!YOUTUBE_OAUTH) return { state: "off", detail: "Google sign-in turned off (YOUTUBE_OAUTH=0); channels go live on stream keys" };
      const ev = await storage.getFeaturedEvent();
      const house = new Set((await storage.listDestinations(ev.id)).filter((d) => !d.signupId && d.platform === "youtube" && d.ownerEmail).map((d) => d.ownerEmail.trim().toLowerCase()));
      const all = await storage.listYoutubeAccounts();
      const chans = [...(await adminChannels()), ...all.filter((a) => a.channelId && house.has(a.email.trim().toLowerCase()))].filter((a, i, l) => l.findIndex((x) => x.id === a.id) === i);
      if (!chans.length) return { state: "off", detail: "No studio channel connected" };
      const parts: string[] = [];
      const broken: string[] = [];
      for (const a of chans) {
        const name = a.channelTitle || a.email;
        const token = await Promise.race([youtubeToken(a.email.trim().toLowerCase()).catch(() => null), new Promise<null>((r) => setTimeout(() => r(null), 5_000))]);
        if (!token) { broken.push(name); continue; }
        // Their broadcasts on air now (one unit of quota).
        const r = await fetch("https://www.googleapis.com/youtube/v3/liveBroadcasts?part=status,snippet&broadcastStatus=active&broadcastType=all&maxResults=5", { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(8_000) });
        if (!r.ok) { broken.push(`${name} (${r.status})`); continue; }
        const j = (await r.json()) as { items?: { snippet?: { title?: string }; status?: { lifeCycleStatus?: string } }[] };
        const on = (j.items ?? []).filter((b) => /live|testing/i.test(b.status?.lifeCycleStatus ?? ""));
        parts.push(on.length ? `${name}: LIVE${on[0].snippet?.title ? ` ("${on[0].snippet.title.slice(0, 40)}")` : ""}` : `${name}: connected, not live`);
      }
      if (broken.length) return { state: "down", detail: `Sign-in failed, connect again: ${broken.join(", ")}${parts.length ? ` · ${parts.join(" · ")}` : ""}` };
      return { state: "ok", detail: parts.join(" · ") };
    },
  });
  addHealthCheck({
    key: "youtube-podcasters", db: true, name: "YouTube (podcasters' channels)", group: "Social and podcasts", powers: "Each show also going out on its own channel in its slot",
    // A sign-in refresh only: no YouTube quota spent.
    run: async () => {
      if (!isYoutubeConfigured()) return { state: "off", detail: "Not set up (GOOGLE_CLIENT_ID)" };
      if (!YOUTUBE_OAUTH) return { state: "off", detail: "Google sign-in turned off (YOUTUBE_OAUTH=0); channels go live on stream keys" };
      const ev = await storage.getFeaturedEvent();
      const lineup = new Map((await storage.listSignups(ev.id)).filter((x) => x.status !== "cancelled").map((x) => [x.email.trim().toLowerCase(), x.podcastName]));
      const accts = (await storage.listYoutubeAccounts()).filter((a) => a.channelId && lineup.has(a.email.trim().toLowerCase()));
      if (!accts.length) return { state: "off", detail: "No podcaster has connected a channel" };
      // All at once: one at a time ran past the check's ten seconds.
      // Five seconds each: one that hangs is reported, not allowed to stall the rest.
      const results = await Promise.all(accts.map(async (a) => ({
        a,
        ok: await Promise.race([youtubeToken(a.email.trim().toLowerCase()).then((t) => (t ? "yes" : "no")).catch(() => "no"), new Promise<string>((r) => setTimeout(() => r("slow"), 5_000))]),
      })));
      const name = (a: (typeof accts)[number]) => lineup.get(a.email.trim().toLowerCase()) || a.channelTitle || a.email;
      const broken = results.filter((x) => x.ok === "no").map(({ a }) => name(a));
      const slow = results.filter((x) => x.ok === "slow").map(({ a }) => name(a));
      if (!broken.length && slow.length) return { state: "ok", detail: `${accts.length - slow.length} of ${accts.length} sign in; Google was slow for ${slow.join(", ")}` };
      return broken.length
        ? { state: "down", detail: `${accts.length - broken.length} of ${accts.length} sign in. Needs reconnecting: ${broken.join(", ")}` }
        : { state: "ok", detail: `All ${accts.length} connected channels sign in` };
    },
  });
  app.get("/api/admin/studio/youtube-channels", requireAdmin, async (_req, res) => {
    noStore(res);
    res.json({ configured: isYoutubeConfigured(), channels: (await adminChannels()).map((a) => ({ id: a.id, title: a.channelTitle || a.email, email: a.email })) });
  });
  app.post("/api/admin/studio/youtube", requireAdmin, async (req, res) => {
    const acct = (await adminChannels()).find((a) => a.id === Number(req.body?.accountId));
    if (!acct) return res.status(404).json({ message: "Connect a YouTube channel first." });
    const privacy = req.body?.privacy === "public" ? "public" : req.body?.privacy === "private" ? "private" : "unlisted";
    const token = await youtubeToken(acct.email.trim().toLowerCase());
    if (!token) return res.status(409).json({ message: "YouTube isn't answering for that channel. Connect it again." });
    const eventId = Number(req.body?.eventId) || (await storage.getFeaturedEvent()).id;
    const ev = await storage.getEventById(eventId);
    try {
      const b = await createBroadcast(token, {
        title: String(req.body?.title ?? "").trim().slice(0, 100) || ev?.name || "MilitaryVoices.io live",
        description: `Live from ${ev?.name ?? "MilitaryVoices.io"} on MilitaryVoices.io.`,
        startAtIso: new Date().toISOString(),
        privacy,
      });
      const row = await storage.createDestination(eventId, "", {
        platform: "youtube",
        label: `${acct.channelTitle || "YouTube"} · ${privacy}`,
        rtmpUrl: b.ingestAddress,
        streamKey: b.streamName,
        enabled: true,
      });
      res.status(201).json({ ...publicDestination(row), watchUrl: b.watchUrl });
    } catch (err: any) {
      console.error("Studio YouTube broadcast failed:", err);
      res.status(502).json({ message: err?.message ?? "YouTube wouldn't open the broadcast. Is live streaming on for that channel?" });
    }
  });

  app.get("/api/youtube/callback", async (req, res) => {
    // Arrived on the old domain: pass Google's answer on to the site's domain.
    const siteHost = new URL(PUBLIC_ORIGIN).host;
    if (req.get("host") !== siteHost && /militaryvoices?\.ai$/.test(req.get("host") ?? "")) {
      res.redirect(`${PUBLIC_ORIGIN}${req.originalUrl}`);
      return;
    }
    const code = typeof req.query.code === "string" ? req.query.code : "";
    const state = typeof req.query.state === "string" ? req.query.state : "";
    const [decodedRaw, then = ""] = (state ? Buffer.from(state, "base64url").toString("utf8") : "").split("\n");
    const decoded = decodedRaw.toLowerCase().trim();
    const onBehalf = decoded.startsWith("admin:");
    const email = onBehalf ? decoded.slice("admin:".length) : decoded;
    const sessionEmail = (getSessionEmail(req) ?? "").toLowerCase().trim();
    const adminEmail = getAdminEmail(req);
    const adminOk = onBehalf && !!adminEmail && (await storage.isAdminEmail(adminEmail));
    // Where to land: the podcaster's dashboard, or the admin's podcasters list.
    // An admin connecting their own channel is setting up the studio: back to it.
    const forStudio = onBehalf && !!adminEmail && email === adminEmail.toLowerCase().trim();
    const back = (result: string) => (forStudio ? `/admin/studio?youtube=${result}` : onBehalf ? `/admin/podcasters?youtube=${result}&for=${encodeURIComponent(email)}` : then === "studio" ? `/my-studio?youtube=${result}` : then ? `/host/dashboard/integrations?youtube=${result}#section-going-out-live` : `/host/dashboard?youtube=${result}`);

    if (!code || !email || (onBehalf ? !adminOk : email !== sessionEmail)) {
      res.redirect(back("failed"));
      return;
    }
    try {
      const t = await exchangeCode(code, youtubeRedirect(req));
      if (!t.refresh_token) {
        // Google only returns one on first consent; we forced prompt=consent,
        // so this means something is wrong rather than "already connected".
        res.redirect(back("noRefresh"));
        return;
      }
      const channel = await myChannel(t.access_token);
      // A Google login with no channel behind it is not a connection. Frank
      // signed in with the account that has no YouTube channel, we saved it
      // as connected, and nothing could ever stream to him. Send them back to
      // choose the account — usually a brand account — that owns the channel.
      if (!channel.id) {
        res.redirect(back("noChannel"));
        return;
      }
      await storage.upsertYoutubeAccount(email, {
        refreshToken: t.refresh_token,
        accessToken: t.access_token,
        expiresAt: new Date(Date.now() + t.expires_in * 1000).toISOString(),
        channelId: channel.id,
        channelTitle: channel.title,
      });
      // They chose Connect over a pasted key: drop the key, since a saved key always wins (22 Nov).
      if (!onBehalf) await setYoutubeKey(email, "").catch(() => {});
      res.redirect(back("connected"));
    } catch (err) {
      console.error("YouTube connect failed:", err);
      res.redirect(back("failed"));
    }
  });

  app.delete("/api/host/youtube", requireHostSession, async (req, res) => {
    await storage.deleteYoutubeAccount((getSessionEmail(req) ?? "").toLowerCase().trim());
    res.json({ ok: true });
  });

  /**
   * Open a broadcast on a podcaster's channel and add it to the destinations
   * for their slot. The producer presses this when their segment comes up.
   */
  app.post("/api/admin/youtube/broadcast", requireAdmin, async (req, res) => {
    if (!isYoutubeConfigured() || !YOUTUBE_OAUTH) {
      res.status(503).json({ message: "YouTube connecting isn't switched on yet." });
      return;
    }
    const signupId = Number(req.body?.signupId) || 0;
    const signup = signupId ? await storage.getSignupById(signupId) : undefined;
    if (!signup) {
      res.status(404).json({ message: "No such booking" });
      return;
    }
    if (req.body?.test !== true) {
      const ev0 = await storage.getEventById(signup.eventId);
      const slot = ev0 ? Date.parse(ev0.startAtUtc) + signup.slotIndex * ev0.slotMinutes * 60_000 : 0;
      if (!ev0 || Date.now() < slot - 15 * 60_000 || Date.now() > slot + ev0.slotMinutes * 60_000) {
        res.status(409).json({ code: "not_yet", message: `Not ${signup.hostName}'s time yet: their channel opens ${slot ? new Intl.DateTimeFormat("en-US", { weekday: "short", hour: "numeric", minute: "2-digit", timeZone: "America/New_York" }).format(new Date(slot - 15 * 60_000)) + " ET" : "on the day"}.` });
        return;
      }
    }
    const acctRow = await storage.getYoutubeAccount(signup.email.toLowerCase().trim());
    if (acctRow && acctRow.enabled === false) {
      res.status(409).json({ message: `${signup.hostName}'s channel is switched off under Streaming to.` });
      return;
    }
    const token = await youtubeToken(signup.email.toLowerCase().trim());
    if (!token) {
      res.status(409).json({ message: `${signup.hostName} hasn't connected their YouTube.` });
      return;
    }
    try {
      const event = await storage.getEventById(signup.eventId);
      const b = await createBroadcast(token, {
        title: signup.podcastName || signup.hostName,
        description: `Live from ${event?.name ?? "MilitaryVoices.io"}.`,
        startAtIso: new Date().toISOString(),
      });
      const created = await storage.createDestination(signup.eventId, signup.email, {
        platform: "youtube",
        label: `${signup.podcastName} · YouTube`,
        rtmpUrl: b.ingestAddress,
        streamKey: b.streamName,
        enabled: true,
        signupId: signup.id,
      });
      res.status(201).json({ ...publicDestination(created), watchUrl: b.watchUrl });
    } catch (err: any) {
      console.error("Couldn't open a YouTube broadcast:", err);
      res.status(502).json({ message: err?.message ?? "YouTube wouldn't open that broadcast." });
    }
  });

  // ---- A podcaster's own destinations -------------------------------------------
  //      Their slot can go out to their own channel as well as ours. They add
  //      the key; the control room attaches it when their slot comes up.
  app.get("/api/host/destinations", requireHostSession, async (req, res) => {
    noStore(res);
    const email = (getSessionEmail(req) ?? "").toLowerCase().trim();
    const eventId = (await storage.getFeaturedEvent()).id;
    const mine = (await storage.listDestinations(eventId)).filter((d) => d.ownerEmail === email);
    res.json(
      mine.map((d) => ({
        id: d.id,
        platform: d.platform,
        label: d.label,
        rtmpUrl: d.rtmpUrl,
        keyHint: d.streamKey ? `••••${d.streamKey.slice(-4)}` : "",
        enabled: d.enabled,
        live: d.live,
      })),
    );
  });

  app.post("/api/host/destinations", requireHostSession, async (req, res) => {
    const parsed = destinationInputSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ message: fromError(parsed.error).toString() });
      return;
    }
    const email = (getSessionEmail(req) ?? "").toLowerCase().trim();
    const event = await storage.getFeaturedEvent();
    // Tie it to the slot they actually hold, so the control room knows when to
    // switch it on.
    const mySignup = (await storage.listSignups(event.id)).find(
      (sg) => sg.email.toLowerCase().trim() === email && sg.status === "confirmed",
    );
    const row = await storage.createDestination(event.id, email, {
      ...parsed.data,
      signupId: mySignup?.id,
    });
    res.status(201).json({ id: row.id, platform: row.platform, label: row.label, rtmpUrl: row.rtmpUrl, keyHint: `••••${row.streamKey.slice(-4)}`, enabled: row.enabled, live: row.live });
  });

  app.delete("/api/host/destinations/:id", requireHostSession, async (req, res) => {
    const email = (getSessionEmail(req) ?? "").toLowerCase().trim();
    const d = await storage.getDestination(Number(req.params.id));
    if (!d || d.ownerEmail !== email) {
      res.status(404).json({ message: "Not found" });
      return;
    }
    if (d.live) {
      res.status(409).json({ message: "That's carrying your slot right now. Ask the producer to drop it first." });
      return;
    }
    await storage.deleteDestination(d.id);
    res.json({ ok: true });
  });

  // ---- A podcaster's own recordings ---------------------------------------------
  //      Their session lands here on its own once the studio stops recording.
  app.get("/api/host/recordings", requireHostSession, async (req, res) => {
    noStore(res);
    const email = getSessionEmail(req) ?? "";
    // One taken out of their Library (an event session the event keeps) isn't shown to them.
    const all = await storage.listRecordingsByEmail(email);
    const list = all.filter((r) => !r.libraryHidden);
    // Live captions saved with it (Library ⋯ → Captions).
    const captioned = await captionedRecordingIds(list.map((r) => r.id));
    // Made with an intro and outro (an edit with the show's card or a guest card): the card says so (7 Dec 2026).
    const bookended = new Set(bookendedIds(all));
    // Separate tracks per person (22 Dec): the card offers them.
    const tracked = await trackedRecordingIds(list.map((r) => r.id)).catch(() => new Set<number>());
    res.json(list.map((r) => ({ ...r, hasCaptions: captioned.has(r.id), withBookends: bookended.has(r.id), ...(tracked.has(r.id) ? { hasTracks: true } : {}) })));
  });

  /** Library folders: the podcaster's own, for sorting episodes. */
  const folderName = (v: unknown) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, 60) : "");
  app.get("/api/host/folders", requireHostSession, async (req, res) => {
    noStore(res);
    res.json(await storage.listFolders(getSessionEmail(req) ?? ""));
  });
  app.post("/api/host/folders", requireHostSession, async (req, res) => {
    const email = getSessionEmail(req) ?? "";
    const name = folderName(req.body?.name);
    if (!name) return res.status(400).json({ message: "Give the folder a name." });
    const mine = await storage.listFolders(email);
    if (mine.length >= 50) return res.status(400).json({ message: "That's 50 folders — tidy a few first." });
    if (mine.some((f) => f.name.toLowerCase() === name.toLowerCase())) return res.status(409).json({ message: "You already have a folder called that." });
    res.status(201).json(await storage.createFolder(email, name));
  });
  app.patch("/api/host/folders/:id", requireHostSession, async (req, res) => {
    const name = folderName(req.body?.name);
    if (!name) return res.status(400).json({ message: "Give the folder a name." });
    const row = await storage.renameFolder(getSessionEmail(req) ?? "", Number(req.params.id), name);
    if (!row) return res.status(404).json({ message: "No such folder." });
    res.json(row);
  });
  /** One folder opened: its recordings, podcast episodes and clips, each in the shape its own list uses. */
  app.get("/api/host/folders/:id", requireHostSession, async (req, res) => {
    noStore(res);
    const email = (getSessionEmail(req) ?? "").trim().toLowerCase();
    const id = Number(req.params.id);
    const folder = (await storage.listFolders(email)).find((f) => f.id === id);
    if (!folder) return res.status(404).json({ message: "No such folder." });
    const [recs, episodes, clipRows] = await Promise.all([storage.listRecordingsByEmail(email), listHostEpisodes(email), hostClips(email)]);
    res.json({ folder, recordings: recs.filter((r) => r.folderId === id && !r.libraryHidden), episodes: episodes.filter((e) => e.folderId === id), clips: clipRows.filter((c) => c.folderId === id) });
  });
  app.delete("/api/host/folders/:id", requireHostSession, async (req, res) => {
    await storage.deleteFolder(getSessionEmail(req) ?? "", Number(req.params.id));
    res.json({ ok: true });
  });
  /** Move an episode (and its clean and edited copies) into a folder, or out (folderId 0). */
  app.post("/api/host/recordings/:id/folder", requireHostSession, async (req, res) => {
    const email = getSessionEmail(req) ?? "";
    const rec = await storage.getRecording(Number(req.params.id));
    if (!rec || rec.email.trim().toLowerCase() !== email.trim().toLowerCase()) return res.status(404).json({ message: "No such recording." });
    const folderId = Number(req.body?.folderId) || 0;
    if (folderId && !(await storage.listFolders(email)).some((f) => f.id === folderId)) return res.status(404).json({ message: "No such folder." });
    const copies = (await storage.listRecordingsByEmail(email)).filter((r) => new RegExp(`^CLEAN_(EDIT_)?${rec.id}(_|$)`).test(r.egressId));
    await storage.fileRecording(email, [rec.id, ...copies.map((c) => c.id)], folderId);
    res.json({ ok: true });
  });

  /**
   * Admin (27 Nov 2026, Andrew: a "Misc/Test" folder): put some of one account's recordings or copies into a folder of
   * theirs, made if it isn't there (same name, any case). Only that account's own recordings; nothing is deleted or sent.
   * { email, name, recordingIds }. A copy filed apart from its source shows in that folder on its own (RecordingsScreen).
   */
  app.post("/api/admin/library-folder", requireAdmin, async (req, res) => {
    if ((req as any).studioHost || (req as any).eventAdmin) return res.status(403).json({ message: "Admins only." });
    const email = String(req.body?.email ?? "").trim().toLowerCase();
    const name = folderName(req.body?.name);
    const ids = (Array.isArray(req.body?.recordingIds) ? req.body.recordingIds : []).map(Number).filter((n: number) => Number.isInteger(n) && n > 0).slice(0, 100);
    if (!email || !name || !ids.length) return res.status(400).json({ message: "Give email, name and recordingIds." });
    const own = new Set((await storage.listRecordingsByEmail(email)).map((r) => r.id));
    const notTheirs = ids.filter((id: number) => !own.has(id));
    if (notTheirs.length) return res.status(400).json({ message: `Not this account's: ${notTheirs.join(", ")}.` });
    const mine = await storage.listFolders(email);
    const folder = mine.find((f) => f.name.toLowerCase() === name.toLowerCase()) ?? (mine.length >= 50 ? null : await storage.createFolder(email, name));
    if (!folder) return res.status(400).json({ message: "That account has 50 folders already." });
    await storage.fileRecording(email, ids, folder.id);
    res.json({ folderId: folder.id, name: folder.name, filed: ids.length });
  });

  // Rename an episode; its clean and edited copies follow, keeping their "(clean)" / "(edited)".
  app.post("/api/host/recordings/:id/title", requireHostSession, async (req, res) => {
    const email = (getSessionEmail(req) ?? "").trim().toLowerCase();
    const rec = await storage.getRecording(Number(req.params.id));
    if (!rec || rec.email.trim().toLowerCase() !== email) return res.status(404).json({ message: "No such recording." });
    const title = String(req.body?.title ?? "").replace(/\s+/g, " ").trim().replace(/ \((clean|edited)\)$/i, "").slice(0, 150);
    if (!title) return res.status(400).json({ message: "Give it a name." });
    await storage.setRecordingTitle(email, rec.id, title);
    const copies = (await storage.listRecordingsByEmail(email)).filter((r) => new RegExp(`^CLEAN_(EDIT_)?${rec.id}(_|$)`).test(r.egressId));
    for (const c of copies) await storage.setRecordingTitle(email, c.id, `${title} (${c.egressId.startsWith("CLEAN_EDIT_") ? "edited" : "clean"})`);
    res.json({ title });
  });

  /** A short-lived signed link, made on demand — the bucket itself is private. */
  app.get("/api/host/recordings/:id/download", requireHostSession, async (req, res) => {
    const email = (getSessionEmail(req) ?? "").toLowerCase().trim();
    const row = await storage.getRecording(Number(req.params.id));
    if (!row || row.email !== email || row.status !== "Ready" || !row.url) {
      res.status(404).json({ message: "Not found" });
      return;
    }
    res.json({ url: await signedRecordingUrl(row.url) });
  });

  /** The file itself, for a <video> (thumbnails, playing it in the page): a redirect to a fresh signed link. */
  /** Which show a recording publishes to (?src=<the recording it was cleaned from>): { show }, the login's one show, or
   *  { show: null } when it has none, so the Library sends them to the podcast page instead of guessing. */
  app.get("/api/host/recordings/:id/show", requireHostSession, async (req, res) => {
    noStore(res);
    const email = (getSessionEmail(req) ?? "").toLowerCase().trim();
    const ids = [Number(req.params.id), Number(req.query.src) || 0];
    for (const id of ids.filter((x) => x > 0)) { const r = await storage.getRecording(id); if (!r || r.email !== email) return res.status(404).json({ message: "We couldn't find that recording." }); }
    const show = await recordingShow(email);
    res.json({ show: show ? { id: show.id, title: show.title } : null });
  });

  app.get("/api/host/recordings/:id/video", requireHostSession, async (req, res) => {
    noStore(res);
    const email = (getSessionEmail(req) ?? "").toLowerCase().trim();
    const row = await storage.getRecording(Number(req.params.id));
    if (!row || row.email !== email || row.status !== "Ready" || !row.url) return res.status(404).end();
    const url = await signedRecordingUrl(row.url, 6 * 3600);
    // ?json=1: the link itself, for a page that reads frames out of it (a redirect would send
    // the storage an "Origin: null" its cross-origin rule doesn't match, and taint the canvas).
    if (req.query.json === "1") return res.json({ url });
    res.redirect(302, url);
  });

  /** A clip's file in one shape, as a link a page can read frames out of (its thumbnail picker). */
  app.get("/api/host/clips/:id/video", requireHostSession, async (req, res) => {
    noStore(res);
    const email = (getSessionEmail(req) ?? "").toLowerCase().trim();
    const clip = await storage.getClip(Number(req.params.id));
    if (!clip || clip.email.trim().toLowerCase() !== email) return res.status(404).json({ message: "Not found" });
    const shape = String(req.query.shape ?? "vertical");
    const url = shape === "square" ? clip.squareUrl : shape === "wide" ? clip.url : clip.verticalUrl;
    if (!url) return res.status(404).json({ message: "That shape isn't ready." });
    res.json({ url });
  });

  /**
   * The cover picked for a video post (a frame from it, or one they uploaded), at its permanent /og/cover address:
   * Upload-Post reads a scheduled post's cover at post time, after a signed link would have run out (30 Nov).
   */
  async function thumbnailFrom(body: any): Promise<string | undefined> {
    const k = typeof body?.thumbnailKey === "string" && /^show-assets\/[\w.-]+$/.test(body.thumbnailKey) ? body.thumbnailKey : "";
    return k ? await postCoverUrl(k) : undefined;
  }

  /**
   * A thumbnail in our clip style (title band over a still), saved where post covers live. The still
   * is one the page took from the video (frameKey). With cover (or no still): the podcast cover in the audio-episode
   * look, from the show they host with us (Andrew, 23 Nov: "make the Thumbnail the Podcast image, just like it is with
   * the audios"). Returns its key; NO_COVER when cover was asked for and their show has no art.
   * With recordingId (the Library recording being posted), the cover, corner logo and name are that recording's show's
   * (PM via UI/UX, 22 Dec: a Warriors' Voice episode's thumbnail had Devil Dawg branding); when its show can't be told,
   * the same as without it.
   */
  async function composeThumbnail(email: string, o: { frameKey?: unknown; title?: unknown; show?: unknown; cover?: unknown; recordingId?: unknown }): Promise<string> {
    const profile = await storage.getProfileByEmail(email);
    const title = String(o.title ?? "").trim().slice(0, 140) || "New episode";
    const forRec = o.recordingId != null ? await recordingShowArt(email, o.recordingId).catch((err) => { console.error("Thumbnail show lookup failed:", (err as Error).message); return null; }) : null;
    const show = (typeof o.show === "string" ? o.show : forRec?.title ?? profile?.podcastName ?? "").trim().slice(0, 80);
    const get = async (url: string) => {
      const r = await fetch(url);
      if (!r.ok) throw new Error(`Couldn't read the picture (${r.status}).`);
      return Buffer.from(await r.arrayBuffer());
    };
    const wantCover = o.cover === true;
    const frameKey = !wantCover && typeof o.frameKey === "string" && /^show-assets\/[\w.-]+$/.test(o.frameKey) ? o.frameKey : "";
    const frame = frameKey ? await get(await signedRecordingUrl(frameKey, 600)) : undefined;
    // The hosted show's cover art (what "Make a video" uses); the profile picture only as the old no-still fallback.
    const art = frame ? "" : forRec ? forRec.art : await showCoverOf(email).catch(() => "");
    if (wantCover && !art) throw Object.assign(new Error("No podcast cover yet."), { code: "NO_COVER" });
    const coverUrl = art || (frame ? "" : profile?.photoUrl ?? "");
    const cover = coverUrl ? await get(coverUrl).catch(() => undefined) : undefined;
    // Their show logo bottom-left, as it sits while they're live (else their cover art); never holds the picture up.
    const corner = !frame ? { url: "", plate: "none" as const } : forRec ? forRec.corner : await cornerLogoOf(email).catch(() => ({ url: "", plate: "none" as const }));
    const logoBuf = corner.url ? await get(corner.url).catch(() => undefined) : undefined;
    const jpg = await renderThumbnail({ title, show, frame, cover, logo: logoBuf ? { buf: logoBuf, plate: corner.plate } : undefined });
    const key = `show-assets/${Date.now()}-${crypto.randomBytes(6).toString("hex")}-thumbnail.jpg`;
    await putRecordingObject(key, jpg, "image/jpeg");
    return key;
  }

  // Post it: the cover for a video post, built when they press the button so it carries the title they settled on.
  app.post("/api/host/thumbnails/compose", requireHostSession, async (req, res) => {
    const email = (getSessionEmail(req) ?? "").toLowerCase().trim();
    try {
      const key = await composeThumbnail(email, { frameKey: req.body?.frameKey, title: req.body?.title, cover: req.body?.cover, recordingId: req.body?.recordingId });
      res.json({ key, url: await signedRecordingUrl(key, 3600) });
    } catch (err) {
      if ((err as { code?: string }).code === "NO_COVER") return res.status(404).json({ message: "No podcast cover yet." });
      console.error("Thumbnail compose failed:", err);
      res.status(502).json({ message: "Couldn't make the thumbnail." });
    }
  });

  // Post-production: the same, for a podcaster's post we make (post-for), with a preview link.
  app.post("/api/admin/thumbnails/compose", requireAdmin, async (req, res) => {
    const email = String(req.body?.email ?? "").toLowerCase().trim();
    if (!email) return res.status(400).json({ message: "Whose post?" });
    try {
      const key = await composeThumbnail(email, { frameKey: req.body?.frameKey, title: req.body?.title, show: req.body?.show, cover: req.body?.cover, recordingId: req.body?.recordingId });
      res.json({ key, url: await signedRecordingUrl(key, 3600) });
    } catch (err) {
      if ((err as { code?: string }).code === "NO_COVER") return res.status(404).json({ message: "No podcast cover yet." });
      console.error("Admin thumbnail compose failed:", err);
      res.status(502).json({ message: (err as Error).message || "Couldn't make the thumbnail." });
    }
  });

  /** YouTube's settings from a Post it body; a thumbnail is one of their uploads, signed for Upload-Post to fetch. */
  async function youtubeFrom(body: any) {
    const y = body?.youtube;
    if (!y || typeof y !== "object") return undefined;
    const thumbKey = typeof y.thumbnailKey === "string" && /^show-assets\/[\w.-]+$/.test(y.thumbnailKey) ? y.thumbnailKey : "";
    return {
      title: String(y.title ?? "").trim().slice(0, 100) || undefined,
      description: String(y.description ?? "").trim().slice(0, 5000) || undefined,
      privacyStatus: (["public", "unlisted", "private"].includes(y.privacyStatus) ? y.privacyStatus : "public") as "public" | "unlisted" | "private",
      tags: Array.isArray(y.tags) ? y.tags.map((t: unknown) => String(t).trim()).filter(Boolean) : undefined,
      thumbnailUrl: thumbKey ? await postCoverUrl(thumbKey) : undefined,
      madeForKids: y.madeForKids === true,
      notifySubscribers: y.notifySubscribers !== false,
    };
  }

  /**
   * A YouTube description for a Library video: drafted from the episode's
   * moments, with chapters at their times in this video — exact on a clean
   * copy made since the clean episode kept its cut list, scaled before that.
   * An edited copy (trims, intro) gets the description without chapters.
   */
  app.get("/api/host/recordings/:id/youtube-draft", requireHostSession, async (req, res) => {
    noStore(res);
    const email = (getSessionEmail(req) ?? "").trim().toLowerCase();
    const rec = await storage.getRecording(Number(req.params.id));
    if (!rec || rec.email.trim().toLowerCase() !== email) return res.status(404).json({ message: "No such recording." });
    const m = rec.egressId.match(/^CLEAN_(EDIT_)?(\d+)/);
    const original = m ? await storage.getRecording(Number(m[2])) : rec;
    if (!original) return res.status(404).json({ message: "No such recording." });
    const clips = (await storage.listClips(original.id)).filter((c) => c.source !== "clean");
    let clean: CleanResult | null = null;
    try { clean = original.clean ? JSON.parse(original.clean) : null; } catch { clean = null; }
    const place = (t: number) => (m && !m[1] && clean ? toCleanTime(t, clean) : t);
    const chapters = m?.[1] ? "" : chaptersFrom(clips.map((c) => ({ title: c.title, at: place(c.startSec) })), rec.durationSec);
    const show = await showNameFor(original);
    const description = await draftYoutubeDescription({ show, title: original.title, clips });
    res.json({
      title: postableTitle(original.title).slice(0, 100),
      description: chapters ? `${description}\n\nChapters\n${chapters}` : description,
      chapters: Boolean(chapters),
      tags: [show, "military podcast", "veteran podcast"].filter(Boolean),
    });
  });

  /** A notification to their devices, after the reply (kept alive on Vercel so the job's caller never waits on it). */
  function pushAfter(email: string, msg: PushMessage) {
    const p = notify(email, msg).catch(() => 0);
    try { waitUntil(p); } catch { /* not on Vercel */ }
  }

  /** "Post later": an ISO time from the body, "past" when it's already gone, or "" for now. */
  function scheduleFrom(body: any): string | "past" {
    const raw = String(body?.scheduledAt ?? "").trim();
    if (!raw) return "";
    const t = Date.parse(raw);
    if (!Number.isFinite(t)) return "";
    if (t < Date.now() + 60_000) return "past";
    return new Date(t).toISOString();
  }

  /**
   * Post and keep a row of it. The row is made first so its id can go to
   * Upload-Post as our external id: its history then gives back each
   * platform's live link and status. "queue": the next open slot in their
   * posting queue, and the reply says which.
   */
  async function publishAndRecord(o: {
    email: string; kind: string; refId: number; shape: string; title: string; description: string; platforms: string[]; when: string; queue: boolean; mediaKey?: string;
    publish: (x: { externalId: string; addToQueue: boolean; scheduledDate?: string }) => Promise<PublishResult>;
  }): Promise<{ scheduled: boolean; scheduledAt: string }> {
    const row = await storage.addHostPost({ email: o.email, kind: o.kind, refId: o.refId, shape: o.shape, title: o.title, description: o.description, platforms: o.platforms.join(","), scheduledAt: o.when || "", status: "sending", error: "", jobId: "", requestId: "", results: "", mediaKey: o.mediaKey ?? "", metrics: "", metricsAt: "" });
    try {
      const r = await o.publish({ externalId: `hp-${row.id}`, addToQueue: o.queue && !o.when, scheduledDate: o.when || undefined });
      const raw = o.when || (o.queue ? r.scheduledDate ?? "" : "");
      const at = raw && Number.isFinite(Date.parse(raw)) ? new Date(raw).toISOString() : "";
      await storage.updateHostPost(row.id, { status: at ? "scheduled" : "sent", scheduledAt: at, jobId: r.jobId ?? "", requestId: r.requestId ?? `hp-${row.id}` });
      // Its YouTube upload, kept to send again if YouTube's daily limit stops it (postReconcile.ts, 22 Dec 2026).
      if (r.youtubeRetry) await import("./postReconcile.js").then((m) => m.saveYoutubeHold(row.id, r.youtubeRetry!));
      return { scheduled: Boolean(at), scheduledAt: at };
    } catch (err) {
      await storage.deleteHostPost(row.id);
      throw err;
    }
  }

  // Save in the post window (23 Dec). Before the publish routes below: it takes hold of a saved post as it goes out.
  registerSavedPosts(app, requireHostSession);
  // The picture a clip shows before it plays, saved and taken off (23 Dec); hostClips sends it back with the list.
  registerClipPictures(app, requireHostSession);

  /** A picture uploaded just for this post, to their accounts: now, a time, or the next open slot. */
  app.post("/api/host/posts/photo", requireHostSession, async (req, res) => {
    if (!isUploadPostConfigured()) return res.status(503).json({ message: "Posting to socials isn't switched on yet." });
    const email = (getSessionEmail(req) ?? "").toLowerCase().trim();
    const key = String(req.body?.storageKey ?? "");
    if (!/^show-assets\/[\w.-]+$/.test(key)) return res.status(400).json({ message: "Upload the picture first." });
    const profile = await storage.getProfileByEmail(email);
    if (!profile?.uploadPostUsername) return res.status(400).json({ message: "Connect your social accounts first." });
    if (await socialBlocked(email, res)) return;
    const platforms = await dropFacebookIfOff(email, (Array.isArray(req.body?.platforms) ? req.body.platforms : []).map((p: unknown) => String(p).toLowerCase().trim()).filter((p: string) => p && p !== "youtube") as string[]);
    if (platforms.length === 0) return res.status(400).json({ message: "Pick at least one account to post to." });
    const when = scheduleFrom(req.body);
    if (when === "past") return res.status(400).json({ message: "Pick a time in the future." });
    const title = String(req.body?.title ?? "").trim().slice(0, 300) || "Photo";
    const description = String(req.body?.description ?? "").trim();
    try {
      // Fetched when it goes out, which for a queued or scheduled post can be days away.
      const photoUrl = await signedRecordingUrl(key, 7 * 24 * 3600);
      const out = await publishAndRecord({
        email, kind: "photo", refId: 0, shape: "", title, description, platforms, when: when || "", queue: req.body?.queue === true, mediaKey: key,
        // Instagram posts only the title unless it's given the caption itself (16 Dec: a saved image's caption must reach it).
        publish: (x) => publishPhoto({ username: profile.uploadPostUsername!, platforms, photoUrl, title, description: description || undefined, instagramCaption: description || undefined, scheduledDate: x.scheduledDate, timezone: x.scheduledDate ? String(req.body?.timezone ?? "") || undefined : undefined, addToQueue: x.addToQueue, externalId: x.externalId }),
      });
      res.json({ ok: true, ...out });
    } catch (err: any) {
      console.error("Publishing a photo failed:", err);
      // Their Upload-Post profile is gone: say reconnect, not a raw 400 (30 Nov).
      res.status(profileGone(err) ? 409 : 502).json({ message: err?.message ?? "Couldn't post that right now.", ...(profileGone(err) ? { reconnect: true } : {}) });
    }
  });

  /** A photo post's picture, for its thumbnail: a redirect to a fresh signed link. */
  app.get("/api/host/posts/:id/media", requireHostSession, async (req, res) => {
    noStore(res);
    const email = (getSessionEmail(req) ?? "").toLowerCase().trim();
    const row = await storage.getHostPost(Number(req.params.id));
    if (!row || row.email !== email || !row.mediaKey) return res.status(404).end();
    res.redirect(302, await signedRecordingUrl(row.mediaKey, 3600));
  });

  /** One clip, in one shape, to their connected accounts — now or later. */
  app.post("/api/host/clips/:id/publish", requireHostSession, async (req, res) => {
    if (!isUploadPostConfigured()) return res.status(503).json({ message: "Posting to socials isn't switched on yet." });
    const email = (getSessionEmail(req) ?? "").toLowerCase().trim();
    const clip = await storage.getClip(Number(req.params.id));
    if (!clip || clip.email.trim().toLowerCase() !== email) return res.status(404).json({ message: "Not found" });
    const shape = ["vertical", "square", "wide"].includes(req.body?.shape) ? String(req.body.shape) : "vertical";
    const videoUrl = shape === "square" ? clip.squareUrl : shape === "wide" ? clip.url : clip.verticalUrl;
    if (!videoUrl) return res.status(409).json({ message: "That shape isn't ready." });
    const profile = await storage.getProfileByEmail(email);
    if (!profile?.uploadPostUsername) return res.status(400).json({ message: "Connect your social accounts first." });
    if (await socialBlocked(email, res)) return;
    const platforms = await dropFacebookIfOff(email, (Array.isArray(req.body?.platforms) ? req.body.platforms : []).map((p: unknown) => String(p).toLowerCase().trim()).filter(Boolean) as string[]);
    if (platforms.length === 0) return res.status(400).json({ message: "Pick at least one account to post to." });
    const when = scheduleFrom(req.body);
    if (when === "past") return res.status(400).json({ message: "Pick a time in the future." });
    const title = String(req.body?.title ?? clip.title).trim() || clip.title;
    const description = String(req.body?.description ?? "").trim();
    try {
      const youtube = await youtubeFrom(req.body);
      const thumbnailUrl = await thumbnailFrom(req.body);
      const out = await publishAndRecord({
        email, kind: "clip", refId: clip.id, shape, title, description, platforms, when: when || "", queue: req.body?.queue === true,
        publish: (x) => publishVideo({ username: profile.uploadPostUsername!, platforms, videoUrl, title, description: description || undefined, scheduledDate: x.scheduledDate, timezone: x.scheduledDate ? String(req.body?.timezone ?? "") || undefined : undefined, youtube, thumbnailUrl, addToQueue: x.addToQueue, externalId: x.externalId }),
      });
      res.json({ ok: true, ...out });
    } catch (err: any) {
      console.error("Publishing a clip failed:", err);
      // Their Upload-Post profile is gone: say reconnect, not a raw 400 (30 Nov).
      res.status(profileGone(err) ? 409 : 502).json({ message: err?.message ?? "Couldn't post that right now.", ...(profileGone(err) ? { reconnect: true } : {}) });
    }
  });

  /**
   * What they've posted and scheduled, newest first. Posts that have gone out
   * (or were due to) and don't yet have every platform's outcome are looked
   * up in Upload-Post's history by our external id, a few per call, and the
   * live links and failures kept on the row.
   */
  app.get("/api/host/posts", requireHostSession, async (req, res) => {
    noStore(res);
    const email = (getSessionEmail(req) ?? "").toLowerCase().trim();
    const rows = await storage.listHostPosts(email);
    // Scheduled before job ids were kept: find each in Upload-Post's schedule
    // (same title, same minute) so it can be moved or cancelled like any other.
    const orphans = rows.filter((r) => r.status === "scheduled" && !r.jobId && Date.parse(r.scheduledAt) > Date.now());
    if (orphans.length && isUploadPostConfigured()) {
      try {
        const profile = await storage.getProfileByEmail(email);
        const jobs = profile?.uploadPostUsername ? await listScheduledPosts(profile.uploadPostUsername) : [];
        for (const r of orphans) {
          const j = jobs.find((x) => Math.abs(Date.parse(x.scheduled_date) - Date.parse(r.scheduledAt)) < 90_000 && (x.title ?? "").trim() === r.title.trim())
            ?? jobs.find((x) => Math.abs(Date.parse(x.scheduled_date) - Date.parse(r.scheduledAt)) < 90_000);
          if (j?.job_id && !rows.some((o) => o.jobId === j.job_id)) {
            await storage.updateHostPost(r.id, { jobId: j.job_id });
            r.jobId = j.job_id;
          }
        }
      } catch (err) {
        console.warn("Matching scheduled posts to their jobs:", (err as Error).message);
      }
    }
    const known = (r: HostPostRow) => { try { return r.results ? (JSON.parse(r.results) as PostResult[]) : []; } catch { return []; } };
    const due = rows.filter((r) => r.requestId && (r.status === "sent" || (r.status === "scheduled" && Date.parse(r.scheduledAt) < Date.now() - 60_000))
      && r.platforms.split(",").filter(Boolean).some((p) => !known(r).some((k) => k.platform === p))
      && Date.now() - Date.parse(r.scheduledAt || r.createdAt) < 14 * 86400_000).slice(0, 6);
    // The same check the 5-minute cron runs for overdue posts nobody opened (postReconcile.ts, 19 Dec).
    await Promise.all(due.map(async (r) => {
      const patch = await reconcilePost(r);
      if (patch) Object.assign(r, patch);
    }));
    res.json(rows);
  });

  /**
   * The Upload-Post job behind one of their scheduled posts: the one we kept,
   * or (for posts from before job ids were kept) the job in their schedule
   * with the same title at the same minute. "gone" when their schedule has
   * nothing for it, i.e. it isn't waiting to go out anywhere.
   */
  async function jobFor(email: string, row: HostPostRow): Promise<string | "gone"> {
    if (row.jobId) return row.jobId;
    const profile = await storage.getProfileByEmail(email);
    if (!profile?.uploadPostUsername) return "gone";
    const jobs = await listScheduledPosts(profile.uploadPostUsername);
    const near = jobs.filter((x) => Math.abs(Date.parse(x.scheduled_date) - Date.parse(row.scheduledAt)) < 90_000);
    const j = near.find((x) => (x.title ?? "").trim() === row.title.trim()) ?? (near.length === 1 ? near[0] : undefined);
    if (!j) return near.length ? "" : "gone";
    await storage.updateHostPost(row.id, { jobId: j.job_id });
    return j.job_id;
  }

  /** Move a scheduled post (or change its words) before it goes out. */
  app.patch("/api/host/posts/:id", requireHostSession, async (req, res) => {
    const email = (getSessionEmail(req) ?? "").toLowerCase().trim();
    const row = await storage.getHostPost(Number(req.params.id));
    if (!row || row.email !== email) return res.status(404).json({ message: "No such post." });
    if (row.status !== "scheduled") return res.status(409).json({ message: "Only a scheduled post can be moved." });
    const at = req.body?.scheduledAt ? scheduleFrom(req.body) : "";
    if (at === "past") return res.status(400).json({ message: "Pick a time in the future." });
    const title = typeof req.body?.title === "string" ? req.body.title.trim().slice(0, 300) : undefined;
    const description = typeof req.body?.description === "string" ? req.body.description.trim().slice(0, 4000) : undefined;
    try {
      const job = await jobFor(email, row);
      if (!job || job === "gone") return res.status(409).json({ message: "Couldn't find it in your schedule to move it." });
      await editScheduledPost(job, { scheduledDate: at || undefined, title, caption: description });
      await storage.updateHostPost(row.id, { ...(at ? { scheduledAt: at } : {}), ...(title !== undefined ? { title } : {}), ...(description !== undefined ? { description } : {}) });
      res.json({ ok: true, scheduledAt: at || row.scheduledAt });
    } catch (err) {
      res.status(502).json({ message: `Couldn't move it: ${(err as Error).message}` });
    }
  });

  /** Take a scheduled post back before it goes out. */
  app.delete("/api/host/posts/:id", requireHostSession, async (req, res) => {
    const email = (getSessionEmail(req) ?? "").toLowerCase().trim();
    const row = await storage.getHostPost(Number(req.params.id));
    if (!row || row.email !== email) return res.status(404).json({ message: "No such post." });
    if (row.status !== "scheduled") return res.status(409).json({ message: "It's already gone out." });
    try {
      const job = await jobFor(email, row);
      // Two posts at the same minute and we can't tell which: better to say so than cancel the wrong one.
      if (!job) return res.status(409).json({ message: "Couldn't tell which post that is in your schedule. Cancel it from Upload-Post, or ask us." });
      // Upload-Post no longer has the job (29 Nov: Frank's post 65, scheduled for Oct 19, never went): nothing can go out, so the row just goes.
      if (job !== "gone") await cancelScheduledPost(job).catch((err: Error) => { if (!/job not found/i.test(err.message)) throw err; });
      await storage.deleteHostPost(row.id);
      res.json({ ok: true });
    } catch (err) {
      res.status(502).json({ message: `Couldn't cancel it: ${(err as Error).message}` });
    }
  });

  /**
   * Social analytics for a range (7, 30 or 90 days): views/reach and
   * engagement over time and per platform from Upload-Post's daily snapshots,
   * and each post of ours with its own numbers. Post numbers are read live a
   * few at a time (Upload-Post allows 100 reads per 5 minutes) and kept on the
   * row; a post's are refreshed when they're more than six hours old.
   */
  app.get("/api/host/social/analytics", requireHostSession, async (req, res) => {
    noStore(res);
    const email = (getSessionEmail(req) ?? "").toLowerCase().trim();
    const days = [7, 30, 90].includes(Number(req.query.days)) ? Number(req.query.days) : 30;
    const profile = await storage.getProfileByEmail(email);
    if (!profile?.uploadPostUsername || !isUploadPostConfigured()) return res.json({ days, connected: false });
    const ymd = (t: number) => new Date(t).toISOString().slice(0, 10);
    const end = Date.now();
    const start = end - days * 86400_000;
    const u = profile.uploadPostUsername;
    const [views, engage] = await Promise.all([
      totalImpressions(u, { start: ymd(start), end: ymd(end) }).catch((e) => ({ error: (e as Error).message })),
      totalImpressions(u, { start: ymd(start), end: ymd(end), metrics: ["likes", "comments", "shares", "followers"] }).catch((e) => ({ error: (e as Error).message })),
    ]);
    // Our posts in the range that went out, with fresh-enough numbers.
    const rows = (await storage.listHostPosts(email)).filter((r) => r.status === "sent" && Date.parse(r.scheduledAt || r.createdAt) >= start);
    const stale = rows.filter((r) => r.requestId && !r.requestId.startsWith("hp-") && (!r.metricsAt || end - Date.parse(r.metricsAt) > 6 * 3600_000)).slice(0, 12);
    await Promise.all(stale.map(async (r) => {
      try {
        const a = await postAnalytics(r.requestId);
        const m: PostMetrics = {};
        for (const [pl, v] of Object.entries(a.platforms ?? {})) {
          const pm = v.post_metrics ?? {};
          m[pl] = { views: pm.views ?? pm.impressions ?? pm.plays, likes: pm.likes ?? pm.favorites, comments: pm.comments, shares: pm.shares ?? pm.reposts, saves: pm.saves, reach: pm.reach, ...(v.post_metrics_error ? { error: v.post_metrics_error.slice(0, 200) } : {}) };
        }
        const patch = { metrics: JSON.stringify(m), metricsAt: new Date().toISOString() };
        await storage.updateHostPost(r.id, patch);
        Object.assign(r, patch);
      } catch (err) {
        console.warn(`Post analytics for post ${r.id}:`, (err as Error).message);
      }
    }));
    res.json({
      days,
      connected: true,
      start: ymd(start),
      end: ymd(end),
      views,
      engagement: engage,
      posts: rows.map((r) => ({ id: r.id, kind: r.kind, refId: r.refId, shape: r.shape, title: r.title, at: r.scheduledAt || r.createdAt, platforms: r.platforms, results: r.results, metrics: r.metrics, metricsAt: r.metricsAt })),
    });
  });

  // ---- Notifications (Web Push) -------------------------------------------------

  /** The public key a browser subscribes with; empty when notifications aren't set up. */
  app.get("/api/push/key", (_req, res) => {
    res.json({ key: pushPublicKey() });
  });

  /** This device wants notifications (or is renewing its subscription). */
  app.post("/api/host/push/subscribe", requireHostSession, async (req, res) => {
    const email = (getSessionEmail(req) ?? "").toLowerCase().trim();
    const sub = req.body?.subscription;
    const endpoint = typeof sub?.endpoint === "string" ? sub.endpoint : "";
    const p256dh = typeof sub?.keys?.p256dh === "string" ? sub.keys.p256dh : "";
    const auth = typeof sub?.keys?.auth === "string" ? sub.keys.auth : "";
    if (!/^https:\/\//.test(endpoint) || !p256dh || !auth) return res.status(400).json({ message: "That isn't a push subscription." });
    await storage.savePushSubscription({ email, endpoint, p256dh, auth, userAgent: String(req.get("user-agent") ?? "").slice(0, 300) });
    res.json({ ok: true });
  });

  app.post("/api/host/push/unsubscribe", requireHostSession, async (req, res) => {
    const email = (getSessionEmail(req) ?? "").toLowerCase().trim();
    const endpoint = String(req.body?.endpoint ?? "");
    const mine = (await storage.listPushSubscriptions(email)).some((s) => s.endpoint === endpoint);
    if (mine) await storage.deletePushSubscription(endpoint);
    res.json({ ok: true });
  });

  /** "Send me a test": proves the whole path to this person's devices. */
  app.post("/api/host/push/test", requireHostSession, async (req, res) => {
    const email = (getSessionEmail(req) ?? "").toLowerCase().trim();
    const sent = await notify(email, { title: "Notifications are on", body: "We'll tell you here when your clips and episodes are ready.", url: "/host/dashboard", tag: "test" });
    res.json({ sent });
  });

  /** Their posting queue: the times it posts at, and the next slots, open or taken. */
  app.get("/api/host/social/queue", requireHostSession, async (req, res) => {
    noStore(res);
    const profile = await storage.getProfileByEmail((getSessionEmail(req) ?? "").toLowerCase().trim());
    if (!profile?.uploadPostUsername || !isUploadPostConfigured()) return res.json({ settings: null, slots: [] });
    try {
      const [settings, preview] = await Promise.all([queueSettings(profile.uploadPostUsername), queuePreview(profile.uploadPostUsername, 28)]);
      res.json({ settings, slots: preview.slots ?? [], next: preview.next_available ?? "" });
    } catch (err) {
      res.status(502).json({ message: (err as Error).message });
    }
  });

  app.post("/api/host/social/queue", requireHostSession, async (req, res) => {
    const profile = await storage.getProfileByEmail((getSessionEmail(req) ?? "").toLowerCase().trim());
    if (!profile?.uploadPostUsername) return res.status(400).json({ message: "Connect your social accounts first." });
    if (await socialBlocked(profile.email, res)) return;
    const b = req.body ?? {};
    const slots = (Array.isArray(b.slots) ? b.slots : []).map((x: any) => ({ hour: Math.max(0, Math.min(23, Math.round(Number(x?.hour)))), minute: Math.max(0, Math.min(59, Math.round(Number(x?.minute) || 0))) })).filter((x: any) => Number.isFinite(x.hour)).slice(0, 24);
    const days = (Array.isArray(b.days) ? b.days : []).map(Number).filter((d: number) => Number.isInteger(d) && d >= 0 && d <= 6);
    if (!slots.length || !days.length) return res.status(400).json({ message: "Pick at least one day and one time." });
    try {
      const settings = await saveQueueSettings(profile.uploadPostUsername, { slots, days_of_week: days, ...(typeof b.timezone === "string" && b.timezone ? { timezone: b.timezone } : {}) });
      res.json({ settings });
    } catch (err) {
      res.status(502).json({ message: (err as Error).message });
    }
  });

  /**
   * A whole episode goes to YouTube, and to LinkedIn when it fits (Andrew, 22 Nov: "it should also have LinkedIn there
   * as well"). LinkedIn's API takes videos of 3 s to 30 min and up to 5 GB; a length or size we don't know yet is let
   * through, and LinkedIn says no itself.
   */
  const LINKEDIN_MAX_SEC = 30 * 60;
  const LINKEDIN_MAX_BYTES = 5 * 1024 ** 3;
  const linkedinFit = (row: { durationSec: number; sizeBytes: string }): string => {
    const sec = Number(row.durationSec) || 0;
    const bytes = Number(row.sizeBytes) || 0;
    const mmss = (n: number) => `${Math.floor(n / 60)}:${String(Math.round(n % 60)).padStart(2, "0")}`;
    if (sec > LINKEDIN_MAX_SEC) return `LinkedIn takes videos up to 30:00, and this one is ${mmss(sec)}. Post one of its clips there instead.`;
    if (bytes > LINKEDIN_MAX_BYTES) return "LinkedIn takes videos up to 5 GB, and this file is bigger. Post one of its clips there instead.";
    return "";
  };
  /** What the Post it window needs to know about a whole episode before offering LinkedIn. */
  app.get("/api/host/recordings/:id/post-info", requireHostSession, async (req, res) => {
    noStore(res);
    const email = (getSessionEmail(req) ?? "").toLowerCase().trim();
    const row = await storage.getRecording(Number(req.params.id));
    if (!row || row.email !== email) return res.status(404).json({ message: "Not found" });
    const why = linkedinFit(row);
    res.json({ seconds: Number(row.durationSec) || 0, linkedin: { ok: !why, why } });
  });

  /** Send a finished session to the podcaster's own connected accounts. */
  app.post("/api/host/recordings/:id/publish", requireHostSession, async (req, res) => {
    if (!isUploadPostConfigured()) {
      res.status(503).json({ message: "Posting to socials isn't switched on yet." });
      return;
    }
    const email = (getSessionEmail(req) ?? "").toLowerCase().trim();
    const row = await storage.getRecording(Number(req.params.id));
    if (!row || row.email !== email || row.status !== "Ready" || !row.url) {
      res.status(404).json({ message: "Not found" });
      return;
    }
    const profile = await storage.getProfileByEmail(email);
    const username = profile?.uploadPostUsername;
    if (!username) {
      res.status(400).json({ message: "Connect your social accounts first." });
      return;
    }
    if (await socialBlocked(email, res)) return;
    // A whole episode goes to YouTube and LinkedIn (when it fits); the other apps get its clips.
    const platforms = (Array.isArray(req.body?.platforms) ? req.body.platforms : [])
      .map((p: unknown) => String(p).toLowerCase().trim())
      .filter((p: string) => p === "youtube" || p === "linkedin");
    if (platforms.length === 0) {
      res.status(400).json({ message: "A whole episode goes to YouTube and LinkedIn. For the other apps, post its clips." });
      return;
    }
    if (platforms.includes("linkedin")) {
      const why = linkedinFit(row);
      if (why) return res.status(400).json({ message: why });
    }
    try {
      // Six hours: long enough for Upload-Post to fetch a large file, short
      // enough that the link is useless afterwards.
      const when = scheduleFrom(req.body);
      if (when === "past") return res.status(400).json({ message: "Pick a time in the future." });
      // A voiced Production show (PM for Andrew, 7 Dec 2026): YouTube gets the copy with the intro and outro, whichever
      // card they schedule from, and never the plain cut while that copy is still being made.
      let file = row;
      if (platforms.includes("youtube") && req.body?.again !== true) {
        const lv = await libraryVideoFor(row.id);
        if (lv.wait) return res.status(409).json({ message: "Its intro and outro are still being made. It takes about 15 minutes: schedule it once the copy marked Intro & outro is in your Library." });
        if (lv.use) file = lv.use;
      }
      // Six hours is enough for posting now; a scheduled post is fetched then, so the link has to last. A YouTube post
      // keeps the long link too: if YouTube's daily limit stops it, it is sent again after the reset (youtube_holds).
      const videoUrl = await signedRecordingUrl(file.url, when || req.body?.queue === true || platforms.includes("youtube") ? 7 * 24 * 3600 : 21_600);
      const title = String(req.body?.title ?? row.title ?? "").trim() || row.title || "My session";
      const description = String(req.body?.description ?? "").trim();
      const youtube = await youtubeFrom(req.body);
      const thumbnailUrl = await thumbnailFrom(req.body);
      // Already on YouTube from their podcast: say so rather than post it twice (they can untick YouTube, or say again).
      if (platforms.includes("youtube") && req.body?.again !== true) {
        const sentAt = await podcastYouTubeAt(row.id);
        if (sentAt !== null) return res.status(409).json({ message: `This one's already on YouTube: your podcast posted it${sentAt ? ` on ${new Date(sentAt).toLocaleDateString("en-US", { month: "short", day: "numeric" })}` : ""}. Untick YouTube to post it everywhere else.` });
      }
      const out = await publishAndRecord({
        email, kind: "recording", refId: row.id, shape: "", title, description, platforms, when: when || "", queue: req.body?.queue === true,
        // Its live captions go up with it as YouTube's CC track (Upload-Post adds it after the upload).
        publish: async (x) => {
          // The live captions' times belong to the recording they came from: none on the copy with the intro and outro.
          const track = platforms.includes("youtube") && file.id === row.id ? await youtubeCaptionTrack(row.id, row.url) : undefined;
          return publishVideo({ username, platforms, videoUrl, title, description: description || undefined, scheduledDate: x.scheduledDate, timezone: x.scheduledDate ? String(req.body?.timezone ?? "") || undefined : undefined, youtube: track ? { ...(youtube ?? {}), ...track } : youtube, thumbnailUrl, addToQueue: x.addToQueue, externalId: x.externalId });
        },
      });
      res.json({ ok: true, ...out });
    } catch (err: any) {
      console.error("Publishing a recording failed:", err);
      // Their Upload-Post profile is gone: say reconnect, not a raw 400 (30 Nov).
      res.status(profileGone(err) ? 409 : 502).json({ message: err?.message ?? "Couldn't post that right now.", ...(profileGone(err) ? { reconnect: true } : {}) });
    }
  });

  /**
   * Admin (PM, 7 Dec 2026): one platform of a sent post was taken down there (Riccoh's old #30 videos, deleted from
   * YouTube): its result says removed, with no link, so Social and the YouTube numbers stop pointing at a dead video.
   * The post's other platforms stay as they are. Nothing is sent to the platform; this only records what was done.
   */
  app.patch("/api/admin/host-posts/:id/removed", requireAdmin, async (req, res) => {
    if ((req as any).studioHost || (req as any).eventAdmin) return res.status(403).json({ message: "Admins only." });
    const post = await storage.getHostPost(Number(req.params.id));
    if (!post) return res.status(404).json({ message: "No such post." });
    const platform = String(req.body?.platform ?? "").toLowerCase().trim();
    if (!/^[a-z_]{2,20}$/.test(platform) || !post.platforms.split(",").includes(platform)) return res.status(400).json({ message: "That post didn't go to that platform." });
    let rs: PostResult[] = [];
    try { rs = post.results ? JSON.parse(post.results) : []; } catch { rs = []; }
    const at = new Date().toISOString();
    const next: PostResult[] = [...rs.filter((r) => r.platform !== platform), { platform, ok: false, removed: true, url: "", error: `Removed from ${platform === "youtube" ? "YouTube" : platform}`, at }];
    // Its status stays as it was ("sent": it did go out); the result says what happened after.
    await storage.updateHostPost(post.id, { results: JSON.stringify(next) });
    res.json({ id: post.id, results: next, status: post.status });
  });

  /**
   * Admin: post a podcaster's whole recording to their own connected accounts for them (Frank, 22 Nov 2026: Andrew
   * asked us to put his full 19-minute talk on LinkedIn at the same time as YouTube). Same path as their own Post,
   * so the row shows in their schedule. dryRun: true says what would go, and posts nothing.
   */
  app.post("/api/admin/recordings/:id/post-for", requireAdmin, async (req, res) => {
    if (!isUploadPostConfigured()) return res.status(503).json({ message: "Upload-Post isn't configured." });
    const row = await storage.getRecording(Number(req.params.id));
    if (!row || row.status !== "Ready" || !row.url) return res.status(404).json({ message: "No such ready recording." });
    const email = row.email.trim().toLowerCase();
    const profile = await storage.getProfileByEmail(email);
    const username = profile?.uploadPostUsername;
    if (!username) return res.status(400).json({ message: "They have no connected accounts." });
    const platforms = (Array.isArray(req.body?.platforms) ? req.body.platforms : []).map((p: unknown) => String(p).toLowerCase().trim()).filter((p: string) => p === "linkedin" || p === "youtube");
    if (!platforms.length) return res.status(400).json({ message: "LinkedIn or YouTube." });
    if (platforms.includes("linkedin")) {
      const why = linkedinFit(row);
      if (why) return res.status(400).json({ message: why });
    }
    const when = scheduleFrom(req.body);
    if (when === "past") return res.status(400).json({ message: "Pick a time in the future." });
    const title = String(req.body?.title ?? "").trim().slice(0, 300) || row.title;
    const description = String(req.body?.description ?? "").trim().slice(0, 3000);
    if (req.body?.dryRun === true) return res.json({ dryRun: true, email, username, platforms, when: when || "now", title, description, durationSec: row.durationSec });
    try {
      // The same as their own Post: a voiced Production show's YouTube gets the copy with the intro and outro (7 Dec).
      let file = row;
      if (platforms.includes("youtube") && req.body?.again !== true) {
        const lv = await libraryVideoFor(row.id);
        if (lv.wait) return res.status(409).json({ message: "Its intro and outro are still being made. Try again once its edit is done." });
        if (lv.use) file = lv.use;
      }
      const videoUrl = await signedRecordingUrl(file.url, 7 * 24 * 3600);
      const thumbnailUrl = await thumbnailFrom(req.body);
      const out = await publishAndRecord({
        email, kind: "recording", refId: row.id, shape: "", title, description, platforms, when: when || "", queue: false,
        publish: async (x) => {
          const track = platforms.includes("youtube") && file.id === row.id ? await youtubeCaptionTrack(row.id, row.url) : undefined;
          return publishVideo({ username, platforms, videoUrl, title, description: description || undefined, scheduledDate: x.scheduledDate, addToQueue: false, externalId: x.externalId, thumbnailUrl, youtube: track });
        },
      });
      res.json({ ok: true, ...out });
    } catch (err: any) {
      console.error("Admin post-for failed:", err);
      // Their Upload-Post profile is gone: say reconnect, not a raw 400 (30 Nov).
      res.status(profileGone(err) ? 409 : 502).json({ message: err?.message ?? "Couldn't post that right now.", ...(profileGone(err) ? { reconnect: true } : {}) });
    }
  });

  /** The recording itself, for admin's thumbnail and player (a fresh signed link each time). */
  app.get("/api/admin/recordings/:id/video", requireAdmin, async (req, res) => {
    noStore(res);
    const row = await storage.getRecording(Number(req.params.id));
    if (!row || row.status !== "Ready" || !row.url) return res.status(404).end();
    res.redirect(302, /^https?:\/\//.test(row.url) ? row.url : await signedRecordingUrl(row.url, 6 * 3600));
  });

  app.get("/api/admin/recordings/:id/download", requireAdmin, async (req, res) => {
    const row = await storage.getRecording(Number(req.params.id));
    if (!row || row.status !== "Ready" || !row.url) {
      res.status(404).json({ message: "Not found" });
      return;
    }
    res.json({ url: await signedRecordingUrl(row.url) });
  });

  app.delete("/api/host/assets/:id", requireHostSession, async (req, res) => {
    const email = (req as any).hostEmail as string;
    const id = Number(req.params.id);
    const mine = (await storage.listAssetsByEmail(email)).find((a) => a.id === id);
    if (!mine) {
      res.status(404).json({ message: "Not found" });
      return;
    }
    // Into Recently deleted; its file goes when the 15 days are up. Two stores, two ways out:
    // an R2-backed asset's fileUrl is our own redirect, so it's removed by its key.
    await toTrash({ email, kind: "asset", label: mine.label || mine.fileName || "A file", rows: { showAssets: [mine] }, files: mine.storageKey ? { r2: [mine.storageKey] } : mine.fileUrl ? { supabase: [mine.fileUrl] } : {} });
    await storage.deleteAsset(id, email);
    res.json({ ok: true });
  });

  app.get("/api/admin/assets", requireAdmin, async (_req, res) => {
    res.json(await storage.listAllAssets());
  });

  // ---- Run of show ------------------------------------------------------------
  /**
   * Run of show v2 A9 (Track R, area "run-of-show"): which event a run-of-show route is about, through eventFor. While
   * events:explicit:run-of-show is off (today), every answer is the one the old code gave: eventFor's own pick (the event
   * named, else the featured event, counted as a fallback), and where eventFor would refuse a pick the old code allowed
   * (a studio host's event outside their list, an id with no event), `legacy` gives the old answer. With the switch on, a
   * request that names no event answers 400 "Pick an event."
   */
  async function rosEventId(req: Request, legacy: () => Promise<number>): Promise<number> {
    try {
      return (await eventFor(req, "run-of-show")).id;
    } catch (err) {
      if (err instanceof EventPickError && err.status !== 400) return legacy();
      throw err;
    }
  }

  app.get("/api/admin/run-of-show", requireAdmin, async (req, res) => {
    // A console that names its studio (a LIVE stage studio) reads that studio's own event (Packet B, 27 Nov).
    const eventId = !Number(req.query.eventId) && Number(req.query.studioId)
      ? (await adminStudio(req)).studio.eventId
      : await rosEventId(req, async () => Number(req.query.eventId) || (await storage.getFeaturedEvent()).id);
    // A row that rolls a file says how long the file runs, so a 77-minute
    // episode in a 25-minute slot is seen here and not at 9:31 on the day.
    const rows = await storage.listRunOfShow(eventId);
    res.json(await Promise.all(rows.map(async (r) => ({ ...r, mediaSeconds: r.mediaUrl ? await mediaSecondsFor(r.mediaUrl) : 0 }))));
  });

  /** Build the plan from the schedule: pre-show, then each slot with a sponsor
   *  break and an intro ahead of it. Merged in, so hand edits survive. */
  app.post("/api/admin/run-of-show/generate", requireAdmin, async (req, res) => {
    const eventId = await rosEventId(req, async () => Number(req.body?.eventId) || (await storage.getFeaturedEvent()).id);
    const event = await storage.getEventById(eventId);
    if (!event) {
      res.status(404).json({ message: "Event not found" });
      return;
    }
    const preRollMinutes = Number(req.body?.preRollMinutes) > 0 ? Number(req.body.preRollMinutes) : 15;
    const sponsorMinutes = Number(req.body?.sponsorMinutes) >= 0 ? Number(req.body.sponsorMinutes) : 2;
    const host = (req.body?.hostName as string) || "Riccoh Player";

    const signups = (await storage.listSignups(eventId)).filter((s) => s.status !== "cancelled");
    const bySlot = new Map(signups.map((s) => [s.slotIndex, s]));
    const eventStart = new Date(event.startAtUtc);
    const items: GeneratedRunItem[] = [];

    items.push({
      sourceKey: "preshow",
      kind: "Pre-show",
      title: "Stream live — pre-show",
      notes: "Go live early. Bumper loop, holding slate, sound check.",
      startAtUtc: new Date(eventStart.getTime() - preRollMinutes * 60000).toISOString(),
      durationMinutes: preRollMinutes,
      signupId: null,
    });
    items.push({
      sourceKey: "preshow-sponsor",
      kind: "Sponsor",
      title: "Sponsor reel & event info",
      notes: "Run sponsor spots and the welcome card until the top of the hour.",
      startAtUtc: new Date(eventStart.getTime() - preRollMinutes * 60000).toISOString(),
      durationMinutes: preRollMinutes,
      signupId: null,
    });

    const total = Math.floor((event.durationHours * 60) / event.slotMinutes);
    for (let i = 0; i < total; i++) {
      const blockStart = new Date(eventStart.getTime() + i * event.slotMinutes * 60000);
      const onAir = onAirWindowServer(blockStart, event.onAirMinutes, event.bufferMinutes, event.bufferPosition);
      const signup = bySlot.get(i);
      const who = signup ? `${signup.podcastName} — ${signup.hostName}` : "Open slot";

      items.push({
        sourceKey: `intro-${i}`,
        kind: "Intro",
        title: i === 0 ? `Welcome & introduction — ${host}` : `Intro to ${who}`,
        notes: i === 0 ? "Open the event, then hand to the first show." : `${host} introduces the next show.`,
        startAtUtc: blockStart.toISOString(),
        durationMinutes: 0,
        signupId: signup?.id ?? null,
      });
      items.push({
        sourceKey: `segment-${i}`,
        kind: "Segment",
        title: who,
        notes: signup
          ? signup.showFormat === "prerecorded"
            ? `PRE-RECORDED — roll the episode.${signup.introStyle === "virtual" ? " Live virtual intro first." : ""}`
            : "LIVE — they join from the studio page."
          : "Nobody booked. Fill with sponsor reel or a house segment.",
        startAtUtc: onAir.start.toISOString(),
        durationMinutes: event.onAirMinutes,
        signupId: signup?.id ?? null,
      });
      if (event.bufferMinutes > 0) {
        items.push({
          sourceKey: `handoff-${i}`,
          kind: "Handoff",
          title: `Desk · thanks, sponsor read & handoff`,
          notes: `${sponsorMinutes}-minute sponsor read, then reset for the next show.`,
          startAtUtc: onAir.end.toISOString(),
          durationMinutes: event.bufferMinutes,
          signupId: null,
        });
      }
    }

    res.json(await storage.mergeRunOfShow(eventId, items));
  });

  app.post("/api/admin/run-of-show", requireAdmin, async (req, res) => {
    const eventId = await rosEventId(req, async () => Number(req.body?.eventId) || (await storage.getFeaturedEvent()).id);
    const parsed = runItemInputSchema.safeParse(req.body?.item);
    if (!parsed.success) {
      res.status(400).json({ message: fromError(parsed.error).toString() });
      return;
    }
    const existing = await storage.listRunOfShow(eventId);
    res.status(201).json(await storage.createRunItem(eventId, parsed.data, existing.length));
  });

  app.patch("/api/admin/run-of-show/:id", requireAdmin, async (req, res) => {
    const parsed = runItemInputSchema.partial().safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ message: fromError(parsed.error).toString() });
      return;
    }
    const patch: any = { ...parsed.data };
    if (typeof req.body?.sortIndex === "number") patch.sortIndex = req.body.sortIndex;
    // Rewording a row pins it; `resetToGenerated` hands it back to the generator.
    if (req.body?.resetToGenerated === true) patch.edited = false;
    else if (["kind", "title", "notes", "durationMinutes"].some((k) => k in parsed.data)) patch.edited = true;
    const row = await storage.updateRunItem(Number(req.params.id), patch);
    if (!row) {
      res.status(404).json({ message: "Not found" });
      return;
    }
    // The show's own name lives on its booking: the lineup, the agenda and Alex's answers read it there.
    const showName = typeof req.body?.showName === "string" ? req.body.showName.trim().slice(0, 140) : "";
    if (showName && row.signupId) {
      await storage.setSignupPodcastName(row.signupId, showName);
      runningOrderCache = null;
    }
    res.json(row);
  });

  app.delete("/api/admin/run-of-show/:id", requireAdmin, async (req, res) => {
    await storage.deleteRunItem(Number(req.params.id));
    res.json({ ok: true });
  });

  // ---- Studio -----------------------------------------------------------------
  //      Show control only: who's waiting, who's on stage, and the emergency
  //      clip. The video layer plugs in behind this.
  /**
   * The studio a public link is asking for.
   *
   * A named studio decides its own event. This used to resolve the event first
   * — the featured one when no slug was given — and then accept the studio
   * only if it happened to belong to that event. Every other studio fell
   * through to the marathon's, so pressing "Watch page" from a test event
   * showed the live marathon instead: a different show, to a real audience,
   * with none of your test on it.
   *
   * A hidden event stays hidden. Crew can still preview their own — they are
   * the only people who could have the link — but it is never substituted for
   * something else, which is the failure worth preventing.
   */
  async function studioForSlug(slug?: string, studioId?: number, req?: Request) {
    if (studioId) {
      const picked = await storage.getStudioById(studioId);
      if (picked) {
        const owner = await storage.getEventById(picked.eventId);
        if (owner) {
          if (owner.visible) return { event: owner, studio: picked };
          const adminEmail = req ? getAdminEmail(req) : "";
          if (adminEmail && (await storage.isAdminEmail(adminEmail))) return { event: owner, studio: picked };
          return null;
        }
      }
      return null;
    }
    const event = await publicEvent(slug);
    if (!event) return null;
    return { event, studio: await storage.getOrCreateStudio(event.id) };
  }

  /** A guest's link opens their host's event's green room, whichever event the page would pick by itself. */
  async function studioForGuest(guest: { eventId: number } | null, found: Awaited<ReturnType<typeof studioForSlug>>) {
    if (!guest || (found && found.event.id === guest.eventId)) return found;
    const ev = await storage.getEventById(guest.eventId);
    return ev ? { event: ev, studio: await storage.getOrCreateStudio(ev.id) } : found;
  }

  /** The studio an admin request is talking about, defaulting to the event's own. */
  const readyKey = (eventId: number, email: string) => `ready:${eventId}:${email.trim().toLowerCase()}`;

  /**
   * The console's studio: the studioId named, else the eventId's own studio. With neither (Track R, area "console",
   * Andrew 30 Nov: the console opens on "Pick an event" and never falls back to the Marathon): while
   * events:explicit:console is off, today's answer, the featured event's studio, counted as a fallback; once it's on,
   * 400 "Pick an event." and no studio is made. A studio host or event admin who names nothing gets their own first
   * event once it's on (not counted: theirs isn't the featured event's fallback).
   */
  async function adminStudio(req: Request) {
    // A studio host only ever reaches the studios of the events they host.
    const allowed: number[] | undefined = (req as any).studioHost || (req as any).eventAdmin ? (req as any).studioHostEvents : undefined;
    const wanted = Number(req.query.studioId) || Number(req.body?.studioId) || 0;
    if (wanted) {
      const picked = await storage.getStudioById(wanted);
      if (picked && (!allowed || allowed.includes(picked.eventId))) return { eventId: picked.eventId, studio: picked };
    }
    let eventId = Number(req.query.eventId) || Number(req.body?.eventId) || 0;
    if (!eventId) {
      eventId = allowed?.length
        ? ((await explicitOn("console")) ? allowed[0] : (await storage.getFeaturedEvent()).id)
        : (await featuredFallback(req, "console")).id;
    }
    if (allowed && !allowed.includes(eventId)) eventId = allowed[0];
    return { eventId, studio: await storage.getOrCreateStudio(eventId) };
  }

  function numParam(v: unknown): number | undefined {
    const n = Number(v);
    return Number.isFinite(n) && n > 0 ? n : undefined;
  }

  function withPresence(p: { lastSeenAt: string }) {
    return Date.now() - new Date(p.lastSeenAt).getTime() < PRESENCE_WINDOW_MS;
  }

  /** What a speaker sees: their own state plus whether the room is live. */
  async function speakerState(event: EventRow, studio: StudioRow, clientKey: string, req?: Request, guestOk = false) {
    // Same rule the join endpoint enforces, answered early so the page can
    // explain rather than let someone fill in a form that will be refused.
    let mayJoin = false;
    let crew = false;
    if (req) {
      crew = await isCrew(req, event.id);
      if (crew || guestOk) mayJoin = true;
      else {
        const host = (getSessionEmail(req) ?? "").trim().toLowerCase();
        mayJoin =
          Boolean(host) &&
          ((await storage.listSignups(event.id)).some(
            (sg) => sg.status !== "cancelled" && (sg.email.trim().toLowerCase() === host || (sg.coHostEmail ?? "").trim().toLowerCase() === host),
          ) || (await storage.listCohostSlots(event.id)).some((c) => c.email.trim().toLowerCase() === host));
      }
    }
    const all = await storage.listStudioParticipants(studio.id);
    const me = all.find((p) => p.clientKey === clientKey) ?? null;

    // Someone waiting wants two things the counts alone can't tell them: who is
    // on air right now, and how long until it's their turn.
    const onStage = all
      .filter((p) => p.state === "On stage" && withPresence(p))
      .map((p) => ({ name: p.displayName }));

    let mySlot: { startsAtUtc: string; endsAtUtc: string; label: string } | null = null;
    let myPhotoUrl = "";
    // The signed-in account first, the participant row second.
    //
    // This used to read only the participant's email, which is filled in when
    // they join — so a host who had signed in, held a 3am slot and was
    // standing in the green room was told "no slot on this event", because
    // the row they were being matched on had no address in it yet.
    const sessionEmail = (req ? getSessionEmail(req) : "") ?? "";
    const adminEmail = (req ? getAdminEmail(req) : "") ?? "";
    const email = (sessionEmail || me?.email || "").trim().toLowerCase();
    if (email) {
      const mine = (await storage.listSignups(event.id)).find(
        (sgn) => sgn.status !== "cancelled" && sgn.email.trim().toLowerCase() === email,
      );
      // Their own artwork, so a camera that's off shows who they are rather
      // than a black rectangle.
      myPhotoUrl = mine?.photoUrl || (await storage.getProfileByEmail(email))?.photoUrl || "";
      if (mine) {
        const blockStart = new Date(new Date(event.startAtUtc).getTime() + mine.slotIndex * event.slotMinutes * 60000);
        const air = onAirWindowServer(blockStart, event.onAirMinutes, event.bufferMinutes, event.bufferPosition);
        mySlot = {
          startsAtUtc: air.start.toISOString(),
          endsAtUtc: air.end.toISOString(),
          label: mine.podcastName,
        };
      }
    }

    // Crew hold no slot and have no podcaster profile, so there is no artwork
    // to fall back to — but they are usually on the event team, which does
    // carry a photo. Without this a producer's camera being off is a black
    // rectangle with no clue whose it is.
    const team = await storage.listEventTeam(event.id);
    const teamMe = team.find((m) => {
      const e = m.email.trim().toLowerCase();
      return e && (e === email || e === adminEmail.trim().toLowerCase());
    });
    if (!myPhotoUrl && teamMe) myPhotoUrl = teamMe.photoUrl || "";
    // Who is producing the day, for the small card under the pills. The
    // team carries hosts too; the card is for whoever is running it.
    const producers = team
      .filter((m) => /produc|director|crew|stage/i.test(m.title))
      .map((m) => ({ name: m.name, title: m.title, photoUrl: m.photoUrl }));
    // And who is hosting it: the face a guest will be talking to on air.
    const hosts = team
      .filter((m) => /host|emcee|mc\b/i.test(m.title) && !/produc|director|crew/i.test(m.title))
      .map((m) => ({ name: m.name, title: m.title, photoUrl: m.photoUrl }));

    return {
      /** The crew member's own name from the team card, so the green room does not ask a producer to type it. */
      myName: teamMe?.name || (email ? (await storage.listSignups(event.id)).find((sg) => sg.status !== "cancelled" && sg.email.trim().toLowerCase() === email)?.hostName?.trim() : "") || "",
      producers,
      hosts,
      eventName: event.name,
      studio: {
        name: studio.name,
        status: studio.status,
        fallbackPlaying: studio.fallbackPlaying,
        maxOnStage: studio.maxOnStage,
      },
      // The same shape the watch page renders from, so the green room can show
      // the programme itself rather than a description of it. Read-only here.
      meta: studioMeta(event.name, studio, event),
      /** Whether this visitor may enter — decided here, said before the door. */
      mayJoin,
      me,
      onStage,
      mySlot,
      myPhotoUrl,
      /** Which sign-in the slot was looked up under, so a mismatch is visible. */
      myEmail: email,
      /** True when they got in as crew rather than as someone on the lineup. */
      isCrew: crew,
      /** A host, or the co-host holding the desk now or the next hour: they can add themselves to the stage. */
      canSelfStage: Boolean(me) && (await (async () => {
        // A studio host runs this event's studio, so they can always put themselves on.
        const hostsOfEvent = await studioHostEmails(event.id);
        if ([me!.email, email].some((e) => e && hostsOfEvent.includes(e.trim().toLowerCase()))) return true;
        const hs = await showHosts();
        const soon = new Date(Date.now() + 10 * 60_000).toISOString();
        return isHostAt(me!, hs, new Date().toISOString()) || isHostAt(me!, hs, soon);
      })()),
      onStageCount: onStage.length,
      greenRoomCount: all.filter((p) => p.state === "Green room" && withPresence(p)).length,
    };
  }

  app.get("/api/studio/state", async (req, res) => {
    noStore(res);
    const guest = typeof req.query.g === "string" ? await guestByToken(req.query.g) : null;
    const found = await studioForGuest(guest, await studioForSlug(typeof req.query.slug === "string" ? req.query.slug : undefined, numParam(req.query.studioId), req));
    if (!found) {
      res.status(404).json({ message: "No event" });
      return;
    }
    const clientKey = typeof req.query.clientKey === "string" ? req.query.clientKey : "";
    res.json(await speakerState(found.event, found.studio, clientKey, req, Boolean(guest && guest.eventId === found.event.id)));
  });

  /**
   * A viewer's ticket to the room. No sign-in: this is the public broadcast,
   * and the token can only subscribe — never publish, never see the green
   * room's identities beyond what the stage already shows.
   */
  /**
   * The running order, for the people in it.
   *
   * Read-only on purpose: a podcaster should be able to see where the show is
   * up to and what's next without being able to change it. Only a producer
   * edits scenes, and that stays behind the admin routes.
   */
  app.get("/api/studio/scenes", async (req, res) => {
    noStore(res);
    const found = await studioForSlug(
      typeof req.query.slug === "string" ? req.query.slug : undefined,
      numParam(req.query.studioId),
      req,
    );
    if (!found) {
      res.json({ scenes: [], currentSceneId: 0 });
      return;
    }
    // The same rows the producer's rail renders, so the green room shows the
    // running order itself rather than a summary of it. Read-only by route:
    // there is no write side here at all.
    //
    // The run items and signups travel with them because the rail resolves a
    // scene to its podcaster through those two, and that is what puts a face
    // on the card. Without them the green room drew the same list as a column
    // of identical camera glyphs — the same rail in name only.
    // A scene the producer took in some earlier session is not on air now.
    // Reporting it anyway put an ON AIR badge on a 1:30pm segment while the
    // header two inches above said OFF AIR, sent the green room's rail into
    // the middle of the running order, and had the countdown cards counting
    // down to a pair from the middle of the afternoon. Off air there is no
    // current scene, and the day starts at the top where it actually starts.
    //
    // Only the green room reads this. The producer's own console takes the
    // studio row directly and still sees the last scene it took.
    const live = found.studio.status === "Live";
    const allScenes = await storage.listScenes(found.studio.id);
    res.json({
      currentSceneId: live ? found.studio.currentSceneId : 0,
      // The clock travels with the running order so the green room, the
      // producer and Alex are all reading one number rather than three
      // arrived at separately. Off air there is nothing to be late for.
      clock: live
        ? await (async () => {
            const c = showClock(
              allScenes.map((sc) => ({ id: sc.id, name: sc.name, startAtUtc: sc.startAtUtc })),
              found.studio.currentSceneId,
              found.studio.currentSceneTakenAtUtc,
            );
            const until = await clockUntil();
            if (!c || !until || until.sceneId !== found.studio.currentSceneId) return c;
            return { ...c, windowSeconds: Math.round((Date.parse(until.at) - Date.now()) / 1000), nextSceneName: until.label, nextStartAtUtc: until.at };
          })()
        : null,
      scenes: await Promise.all(allScenes.map(async (sc) => ({ ...sc, mediaSeconds: sc.mediaUrl ? await mediaSecondsFor(sc.mediaUrl) : 0 }))),
      runItems: await storage.listRunOfShow(found.studio.eventId),
      signups: (await storage.listSignups(found.studio.eventId)).filter((x) => x.status !== "cancelled"),
    });
  });

  app.get("/api/watch/token", async (req, res) => {
    noStore(res);
    if (!isLiveKitConfigured()) {
      res.json({ configured: false });
      return;
    }
    const found = await studioForSlug(
      typeof req.query.slug === "string" ? req.query.slug : undefined,
      numParam(req.query.studioId),
      req,
    );
    if (!found) {
      res.json({ configured: false });
      return;
    }
    const { event, studio } = found;
    const room = roomName(studio.id);
    res.json({
      configured: true,
      url: publicLiveKitUrl(),
      room,
      eventName: event.name,
      studioName: studio.name,
      status: studio.status,
      // The same shape the room carries. Room metadata only survives while the
      // room exists, and before the event nobody is in it — so a viewer would
      // join an empty room and get nothing. Seed them from the record instead
      // and let live metadata overwrite it once the studio is actually up.
      meta: studioMeta(event.name, studio, event),
      token: await studioToken({
        room,
        identity: `viewer-${Math.random().toString(36).slice(2, 12)}`,
        name: "Viewer",
        canPublish: false,
        // A public viewer only watches: no data messages, so nobody on the watch page can post a caption line.
        canPublishData: false,
      }),
    });
  });

  app.post("/api/studio/join", async (req, res) => {
    const parsed = studioJoinSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ message: fromError(parsed.error).toString() });
      return;
    }
    // A podcaster's guest comes in on their own link (no account): it names the booking they're on.
    const guestRaw = typeof req.body?.guestToken === "string" ? await guestByToken(req.body.guestToken) : null;
    const found = await studioForGuest(guestRaw, await studioForSlug(typeof req.body?.slug === "string" ? req.body.slug : undefined, numParam(req.body?.studioId), req));
    if (!found) {
      res.status(404).json({ message: "No event" });
      return;
    }
    const guest = guestRaw && guestRaw.eventId === found.event.id ? guestRaw : null;
    // A signed-in podcaster is recognised and gets their show name automatically.
    const hostEmail = getSessionEmail(req);
    const profile = hostEmail ? await storage.getProfileByEmail(hostEmail) : undefined;

    /**
     * Who is allowed in.
     *
     * The green room carries live microphones and every other speaker's face,
     * and it used to take anyone who typed a name. Two ways in now: a
     * podcaster who actually holds a slot on this event, or the crew. The
     * check is here rather than in the browser because the browser is not
     * where a stranger would be.
     */
    // Crew is the same test the page uses to show the way in — admins, the
    // event team (Riccoh, the producers) and the studio crew list — plus the
    // co-hosts who hold an hour at the desk. It used to be admins only here,
    // so a team member signed in as a podcaster was shown "Join" and then
    // refused.
    const crew = await isCrew(req, found.event.id);
    const me = (hostEmail ?? "").trim().toLowerCase();
    const onTheAgenda =
      Boolean(me) &&
      (await storage.listSignups(found.event.id)).some(
        (sg) => sg.status !== "cancelled" && sg.email.trim().toLowerCase() === me,
      );
    const coHost =
      Boolean(me) &&
      ((await storage.listCohostSlots(found.event.id)).some((c) => c.email.trim().toLowerCase() === me) ||
        // The second host on somebody's booking — Jane on the opening.
        (await storage.listSignups(found.event.id)).some((sg) => sg.status !== "cancelled" && (sg.coHostEmail ?? "").trim().toLowerCase() === me));
    if (!crew && !onTheAgenda && !coHost && !guest) {
      res.status(403).json({
        message: hostEmail
          ? "The green room is for podcasters on this event's lineup. Take a time on the agenda and it opens for you."
          : "Sign in as a podcaster to enter the green room.",
      });
      return;
    }

    // A guest is tied to their host's booking (so they come on stage with it), under the name and title the host gave.
    const row = await storage.upsertStudioParticipant(found.studio.id, parsed.data.clientKey, guest && !crew && !onTheAgenda && !coHost ? {
      signupId: guest.signupId,
      displayName: parsed.data.displayName || guest.name,
      displayTitle: parsed.data.displayTitle || guest.title,
      email: guest.email || parsed.data.email,
      role: "Speaker",
    } : {
      ...(parsed.data.signupId ? { signupId: parsed.data.signupId } : {}),
      displayName: parsed.data.displayName || profile?.hostName || "",
      ...(parsed.data.displayTitle !== undefined ? { displayTitle: parsed.data.displayTitle } : {}),
      email: hostEmail || parsed.data.email,
      role: "Speaker",
    });
    if (guest) void markGuestJoined(guest.id).catch(() => {});
    res.status(201).json(row);
  });

  app.post("/api/studio/heartbeat", async (req, res) => {
    noStore(res);
    const parsed = studioHeartbeatSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ message: fromError(parsed.error).toString() });
      return;
    }
    const found = await studioForSlug(typeof req.body?.slug === "string" ? req.body.slug : undefined, numParam(req.body?.studioId), req);
    if (!found) {
      res.status(404).json({ message: "No event" });
      return;
    }
    const all = await storage.listStudioParticipants(found.studio.id);
    if (!all.some((p) => p.clientKey === parsed.data.clientKey)) {
      res.status(404).json({ message: "Join first" });
      return;
    }
    await storage.upsertStudioParticipant(found.studio.id, parsed.data.clientKey, {
      camReady: parsed.data.camReady,
      micReady: parsed.data.micReady,
    });
    // Same shape as /state: one round trip per beat keeps the studio quiet on
    // the database while still moving people between rooms promptly.
    //
    // `req` matters. Everything in speakerState that depends on who is asking
    // — their slot, their artwork, whether they are crew — is read from the
    // session on the request, and this call was omitting it. The heartbeat
    // and the poll therefore returned different answers every few seconds,
    // which showed up as the avatar flickering on and off and the slot
    // appearing and vanishing.
    res.json(await speakerState(found.event, found.studio, parsed.data.clientKey, req));
  });

  // A LiveKit token for one speaker. Everyone who has joined publishes, green
  // room included, so the producer can check their camera and mic before they
  // are on air; what actually reaches the broadcast is decided by the composite.
  app.post("/api/studio/token", async (req, res) => {
    noStore(res);
    if (!isLiveKitConfigured()) {
      res.json({ configured: false });
      return;
    }
    const found = await studioForSlug(typeof req.body?.slug === "string" ? req.body.slug : undefined, numParam(req.body?.studioId), req);
    const key = typeof req.body?.clientKey === "string" ? req.body.clientKey : "";
    if (!found || !key) {
      res.status(404).json({ message: "No event" });
      return;
    }
    const me = (await storage.listStudioParticipants(found.studio.id)).find((p) => p.clientKey === key);
    if (!me) {
      res.status(404).json({ message: "Join first" });
      return;
    }
    const room = roomName(found.studio.id);
    res.json({
      configured: true,
      url: publicLiveKitUrl(),
      room,
      identity: `p-${me.id}`,
      token: await studioToken({
        room,
        identity: `p-${me.id}`,
        name: me.displayName || "Speaker",
        canPublish: true,
        // Their picture travels with them, so wherever their camera is off —
        // the stage, the console, the green room — it shows who they are.
        attributes: {
          state: me.state, participantId: String(me.id), displayTitle: me.displayTitle ?? "", photoUrl: await personPhoto(found.studio.eventId, me.email),
          // Co-hosts coming in through a guest link still sit with the hosts.
          ...(isShowHost(me, await showHosts()) ? { role: "studio-host" } : {}),
        },
      }),
    });
  });

  /**
   * Change the name that shows under your own picture.
   *
   * It is the name the room sees and the name the lower third carries, and
   * until now it could only be set once, on the way in — so anybody who typed
   * it in a hurry, or was auto-filled with the wrong one, was stuck with it in
   * front of an audience. Scoped to the caller's own clientKey: you can rename
   * yourself and nobody else.
   */
  app.post("/api/studio/rename", async (req, res) => {
    const found = await studioForSlug(typeof req.body?.slug === "string" ? req.body.slug : undefined, numParam(req.body?.studioId), req);
    if (!found) {
      res.status(404).json({ message: "No event" });
      return;
    }
    const clientKey = typeof req.body?.clientKey === "string" ? req.body.clientKey : "";
    const displayName = String(req.body?.displayName ?? "").trim().slice(0, 60);
    if (!clientKey || !displayName) {
      res.status(400).json({ message: "A name is required." });
      return;
    }
    const all = await storage.listStudioParticipants(found.studio.id);
    if (!all.some((p) => p.clientKey === clientKey)) {
      res.status(404).json({ message: "You're not in this room." });
      return;
    }
    await storage.upsertStudioParticipant(found.studio.id, clientKey, { displayName });
    res.json(await speakerState(found.event, found.studio, clientKey, req));
  });

  app.post("/api/studio/leave", async (req, res) => {
    const found = await studioForSlug(typeof req.body?.slug === "string" ? req.body.slug : undefined, numParam(req.body?.studioId), req);
    const key = typeof req.body?.clientKey === "string" ? req.body.clientKey : "";
    if (found && key) {
      const me = (await storage.listStudioParticipants(found.studio.id)).find((p) => p.clientKey === key);
      if (me) await storage.removeStudioParticipant(me.id);
    }
    res.json({ ok: true });
  });

  /**
   * "We're done": the people on stage say their segment is over. In SI-Auto
   * the next scene is taken at once; in Manual the producer is told. This is
   * the only thing that moves a live segment on by itself (6 Oct AAR: three
   * shows were cut into on the clock or on a queued instruction).
   */
  app.post("/api/studio/done", async (req, res) => {
    const found = await studioForSlug(typeof req.body?.slug === "string" ? req.body.slug : undefined, numParam(req.body?.studioId), req);
    const key = typeof req.body?.clientKey === "string" ? req.body.clientKey : "";
    if (!found || !key) return res.status(404).json({ message: "No studio" });
    const me = (await storage.listStudioParticipants(found.studio.id)).find((p) => p.clientKey === key);
    if (!me || me.state !== "On stage") return res.status(403).json({ message: "Only the people on stage can say they're done." });
    res.json(await markDone(found.studio.id, me.displayName));
  });
  app.post("/api/admin/studio/done", requireAdmin, async (req, res) => {
    const { studio } = await adminStudio(req);
    res.json(await markDone(studio.id, "The producer"));
  });

  // ---- Studio: the control room -------------------------------------------------
  /** Every studio for the event. The first is the event's own; the rest are
   *  side rooms — a rehearsal, a test, a second stage running in parallel. */
  app.get("/api/admin/studios", requireAdmin, async (req, res) => {
    noStore(res);
    if (req.query.all === "1") {
      // Every studio across every event, for the Studios tab.
      const events = await storage.listEvents();
      const rows = await storage.listAllStudios();
      const firstByEvent = new Map<number, number>();
      for (const r of rows) if (!firstByEvent.has(r.eventId)) firstByEvent.set(r.eventId, r.id);
      res.json(
        rows.map((r) => ({
          ...r,
          isPrimary: firstByEvent.get(r.eventId) === r.id,
          eventName: events.find((e) => e.id === r.eventId)?.name ?? "",
        })),
      );
      return;
    }
    const eventId = Number(req.query.eventId) || (await storage.getFeaturedEvent()).id;
    // Make sure the event always has at least its own.
    await storage.getOrCreateStudio(eventId);
    const rows = await storage.listStudios(eventId);
    res.json(rows.map((r, i) => ({ ...r, isPrimary: i === 0 })));
  });

  app.post("/api/admin/studios", requireAdmin, async (req, res) => {
    const eventId = Number(req.body?.eventId) || (await storage.getFeaturedEvent()).id;
    const name = String(req.body?.name ?? "").trim().slice(0, 80);
    res.status(201).json(await storage.createStudio(eventId, name));
  });

  app.delete("/api/admin/studios/:id", requireAdmin, async (req, res) => {
    const id = Number(req.params.id);
    const studio = await storage.getStudioById(id);
    if (!studio) {
      res.status(404).json({ message: "Not found" });
      return;
    }
    const all = await storage.listStudios(studio.eventId);
    if (all[0]?.id === id) {
      res.status(409).json({ message: "That's the event's own studio. It can be renamed, but not removed." });
      return;
    }
    if (studio.broadcastEgressId || studio.recordingEgressId) {
      res.status(409).json({ message: "Stop the broadcast and the recording first." });
      return;
    }
    await storage.deleteStudio(id);
    res.json({ ok: true });
  });

  app.get("/api/admin/studio", requireAdmin, async (req, res) => {
    noStore(res);
    const { studio } = await adminStudio(req);
    const participants = await storage.listStudioParticipants(studio.id);
    const hosts = await showHosts();
    const photos = await Promise.all(participants.map((p) => (withPresence(p) ? personPhoto(studio.eventId, p.email) : Promise.resolve(""))));
    res.json({
      studio: { ...studio, clockUntil: await clockUntil() },
      participants: participants.map((p, i) => ({ ...p, present: withPresence(p), isHost: isShowHost(p, hosts), photoUrl: photos[i] })),
    });
  });

  // The producer watches but never publishes, and holds roomAdmin so they can
  // move people around from the console.
  app.post("/api/admin/studio/token", requireAdmin, async (req, res) => {
    noStore(res);
    if (!isLiveKitConfigured()) {
      res.json({ configured: false });
      return;
    }
    const { studio } = await adminStudio(req);
    const room = roomName(studio.id);
    const email = (req as any).adminEmail || getAdminEmail(req) || "console";

    // Watching the room and being in it are different jobs. A producer who
    // wants to appear needs a real participant row, so they show up in the
    // green room and get promoted the same way as everyone else — the stage
    // shouldn't have a special case for the person running it.
    const person = await studioPerson(email);
    if (req.body?.publish === true) {
      const row = await storage.upsertStudioParticipant(studio.id, `admin:${email}`, {
        displayName: person.name || String(req.body?.displayName ?? "").trim() || "Host",
        email,
        role: "Host",
      });
      res.json({
        configured: true,
        url: publicLiveKitUrl(),
        room,
        publishing: true,
        clientKey: `admin:${email}`,
        participantId: row.id,
        token: await studioToken({
          room,
          identity: `p-${row.id}`,
          name: row.displayName || "Host",
          canPublish: true,
          admin: true,
          attributes: { state: row.state, participantId: String(row.id), displayTitle: row.displayTitle || person.title, role: "studio-host", photoUrl: person.photoUrl },
        }),
      });
      return;
    }

    res.json({
      configured: true,
      url: publicLiveKitUrl(),
      room,
      publishing: false,
      // Named and pictured, so the people waiting can see who is running the room.
      token: await studioToken({
        room,
        identity: `producer-${email}${/^[a-z0-9]{4,12}$/.test(String(req.body?.tabKey ?? "")) ? `-${req.body.tabKey}` : ""}`,
        name: person.name,
        canPublish: false,
        admin: true,
        attributes: { state: "Green room", role: "studio-host", displayTitle: person.title, photoUrl: person.photoUrl },
      }),
    });
  });

  /** The corner logo. An image, not a clip — stored like a sponsor mark. */
  app.post(
    "/api/admin/studio/logo",
    requireAdmin,
    (req, res, next) => {
      upload.single("logo")(req, res, (err: any) => {
        if (err) {
          res.status(400).json({ message: err.message || "Couldn't read that image." });
          return;
        }
        next();
      });
    },
    async (req, res) => {
      if (!req.file) {
        res.status(400).json({ message: "Attach an image. A PNG or SVG with a transparent background sits best over video." });
        return;
      }
      const { studio } = await adminStudio(req);
      const ext = (req.file.mimetype.split("/")[1] || "png").replace("svg+xml", "svg").replace("jpeg", "jpg");
      let url = "";
      try {
        url = await uploadPhoto(`studio-logos/${Date.now()}-${crypto.randomBytes(5).toString("hex")}.${ext}`, req.file.buffer, req.file.mimetype);
      } catch (err) {
        console.error("Studio logo upload failed:", err);
        res.status(502).json({ message: "Couldn't store that image. Try again." });
        return;
      }
      // Uploading one means wanting it on screen; hiding it is one switch away.
      const updated = await storage.updateStudio(studio.id, { logoUrl: url, logoVisible: true });
      if (updated) {
        const ev = await storage.getEventById(studio.eventId);
        await syncRoomMetadata(roomName(studio.id), studioMeta(ev?.name ?? "", updated, ev));
      }
      res.status(201).json(updated);
    },
  );

  /**
   * The loops the standby button can roll: the standby clips we've uploaded
   * (latest of each, named for what they say) and any media-library clip
   * named as a loop, "(10s loop)". The studio's current one is marked.
   */
  const STANDBY_NAMES: Record<string, string> = {
    break_h3_10s: "We'll be right back",
    tunein_h3_10s: "Tune in",
    "tunein-lineup": "Tonight's lineup",
    break_15s: "Short break",
  };
  app.get("/api/admin/studio/standby-loops", requireAdmin, async (req, res) => {
    noStore(res);
    const { studio } = await adminStudio(req);
    const out: { label: string; url: string }[] = [];
    const seen = new Set<string>();
    try {
      for (const f of await listShowAssets("standby")) {
        const base = f.name.replace(/^\d+-[0-9a-f]+-/, "").replace(/\.[a-z0-9]+$/i, "");
        if (seen.has(base)) continue;
        seen.add(base);
        out.push({ label: STANDBY_NAMES[base] ?? base.replace(/[_-]+/g, " "), url: f.url });
      }
    } catch (err) {
      console.warn("Standby list failed:", (err as Error).message);
    }
    for (const a of await storage.listAllAssets()) {
      if (!isHouse(a.email) || !a.storageKey?.startsWith("studio/") || !/\([^()]*\bloop\)\s*$/i.test(a.label ?? "")) continue;
      const label = (a.label ?? "").replace(/\s*\([^()]*\bloop\)\s*$/i, "").trim();
      if (out.some((o) => o.label.toLowerCase() === label.toLowerCase())) continue;
      out.push({ label, url: `${PUBLIC_ORIGIN}/api/studio/media/${a.id}` });
    }
    res.json({ current: studio.fallbackVideoUrl, loops: out });
  });

  app.patch("/api/admin/studio", requireAdmin, async (req, res) => {
    const parsed = studioUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ message: fromError(parsed.error).toString() });
      return;
    }
    const { eventId, studio } = await adminStudio(req);
    const event = await storage.getEventById(eventId);
    const updated = await storage.updateStudio(studio.id, parsed.data);
    if (updated) {
      // The broadcast layout watches the room, not us — this is what makes the
      // standby clip a real cut on air.
      await syncRoomMetadata(roomName(studio.id), studioMeta(event?.name ?? "", updated, event));
    }
    res.json(updated);
  });

  app.patch("/api/admin/studio/participants/:id", requireAdmin, async (req, res) => {
    const state = String(req.body?.state ?? "");
    if (!["Green room", "On stage", "Off stage"].includes(state)) {
      res.status(400).json({ message: "Unknown state" });
      return;
    }
    const id = Number(req.params.id);
    if (state === "On stage") {
      // Never exceed the stage size the producer set.
      const { studio } = await adminStudio(req);
      const all = await storage.listStudioParticipants(studio.id);
      const onStage = all.filter((p) => p.state === "On stage" && p.id !== id);
      if (onStage.length >= studio.maxOnStage) {
        res.status(409).json({ message: `The stage is full at ${studio.maxOnStage}. Take someone off first.` });
        return;
      }
    }
    const row = await storage.setParticipantState(id, state);
    if (!row) {
      res.status(404).json({ message: "Not found" });
      return;
    }
    await syncParticipantState(roomName(row.studioId), `p-${row.id}`, state, { displayTitle: row.displayTitle ?? "" });
    res.json(row);
  });

  // ---- Studio: participant title (lower third) ---------------------------------
  app.patch("/api/admin/studio/participants/:id/title", requireAdmin, async (req, res) => {
    const id = numParam(req.params.id) ?? 0;
    const title = typeof req.body?.displayTitle === "string" ? req.body.displayTitle.trim().slice(0, 120) : "";
    const row = await storage.setParticipantTitle(id, title);
    if (!row) return res.status(404).json({ message: "Not found" });
    await syncParticipantState(roomName(row.studioId), `p-${row.id}`, row.state, { displayTitle: title });
    res.json(row);
  });

  // ---- Studio: going out, and being kept ---------------------------------------
  //      Two egresses run off the same room. The broadcast is one long
  //      composite pushed to every destination at once; the recording is a
  //      short one per podcaster slot. Stopping a slot recording never touches
  //      what's on air.
  /**
   * Upload the standby clip straight into the show-assets bucket. Nobody has a
   * bare .mp4 URL lying around — they have a file, or a YouTube link — so
   * asking for one was never realistic.
   */
  app.post(
    "/api/admin/studio/standby",
    requireAdmin,
    (req, res, next) => {
      assetUpload.single("file")(req, res, (err: any) => {
        if (err) {
          res.status(400).json({
            message:
              err?.code === "LIMIT_FILE_SIZE"
                ? "That clip is over 50MB. A standby reel only needs to be a minute or two — export it smaller."
                : err.message || "Couldn't accept that file.",
          });
          return;
        }
        next();
      });
    },
    async (req, res) => {
      if (!req.file) {
        res.status(400).json({ message: "Attach a video file." });
        return;
      }
      const { studio } = await adminStudio(req);
      const safe = req.file.originalname.replace(/[^a-zA-Z0-9._-]/g, "_").slice(-80);
      const key = `standby/${Date.now()}-${crypto.randomBytes(6).toString("hex")}-${safe}`;
      let url = "";
      try {
        url = await uploadShowAsset(key, req.file.buffer, req.file.mimetype || "video/mp4");
      } catch (err) {
        console.error("Standby upload failed:", err);
        res.status(502).json({ message: "Upload failed. Try again." });
        return;
      }
      const body = req.body as Record<string, string>;
      const label = String(body?.label ?? "").trim().slice(0, 120);
      // "pre" is the before-the-event card; anything else replaces the standby
      // that plays once the day has started.
      const patch = body?.slot === "pre"
        ? { preVideoUrl: url, preLabel: label || req.file.originalname }
        : { fallbackVideoUrl: url, fallbackLabel: label || req.file.originalname };
      const updated = await storage.updateStudio(studio.id, patch);
      // Viewers read the room's metadata, not the database. Every other studio
      // endpoint pushes after it writes; this one didn't, so an uploaded clip
      // sat in the row while the stage kept showing the idle card.
      if (updated) {
        const ev = await storage.getEventById(studio.eventId);
        await syncRoomMetadata(roomName(studio.id), studioMeta(ev?.name ?? "", updated, ev));
      }
      res.status(201).json(updated);
    },
  );

  /**
   * Everything the producer could put on the stage: clips the podcasters
   * uploaded for their own slots, plus anything admin has added. This is the
   * point of asking them to upload ahead of time.
   */
  app.get("/api/admin/media", requireAdmin, async (req, res) => {
    noStore(res);
    const eventId = Number(req.query.eventId) || (await storage.getFeaturedEvent()).id;
    const signups = await storage.listSignups(eventId);
    const byEmail = new Map(signups.map((sg) => [sg.email.toLowerCase().trim(), sg]));
    const personal = (req as any).personalStudio as number | undefined;
    const assets = personal ? (await storage.listAllAssets()).filter((x) => Number((x as { eventId?: number }).eventId) === personal) : await storage.listAllAssets();
    res.json(
      assets
        // Clips are posts on the podcaster's dashboard, not scene material —
        // including the older ones filed as "Other" ("… - clip 2 - square.mp4").
        .filter((a) => a.kind !== "Clip" && !/ - clip \d+ - (wide|square|vertical)\./i.test(a.fileName))
        // The site's own furniture (marketing previews, help videos) lives in
        // the same table but is not show material.
        .filter((a) => !/^(Pro preview|Help):/i.test(a.label))
        // Playable by everyone who needs to (the watch page, the recorder):
        // a public file, a link, or house media in R2 behind /api/studio/media.
        .filter((a) => a.fileUrl || a.linkUrl || (isHouse(a.email) && a.storageKey.startsWith("studio/")))
        // The producer's order first (dragged in the studio), then newest.
        .sort((x, y) => (x.sortOrder || 1e9) - (y.sortOrder || 1e9) || y.id - x.id)
        .map((a) => {
          const url = a.fileUrl || a.linkUrl || `/api/studio/media/${a.id}`;
          const sg = byEmail.get(a.email.toLowerCase().trim());
          return {
            id: a.id,
            label: a.label || a.fileName || a.kind,
            kind: /\.(png|jpe?g|gif|webp|avif)(\?|$)/i.test(a.fileName || url) ? "image" : "video",
            url,
            owner: sg?.podcastName ?? a.email,
            assetKind: a.kind,
          };
        }),
    );
  });

  /**
   * Put something in the media library from the studio itself.
   *
   * Everything in here used to arrive from a podcaster's own dashboard, which
   * is right for their intro and useless for a background or a sponsor card
   * the producer wants at 3am. Same two-step upload as the host side: the
   * browser PUTs straight to storage and only tells us where it landed, so a
   * 400MB reel is not trying to squeeze through a request body.
   */
  /**
   * The studio's fallback door, same as the podcasters': the R2 bucket has no
   * CORS policy, so a browser PUT to it is refused and the file comes through
   * here instead. A function body carries up to ~100MB; past that the bucket
   * needs its CORS opened.
   */
  app.post(
    "/api/admin/media/upload",
    requireAdmin,
    express.raw({ type: "*/*", limit: "95mb" }),
    async (req, res) => {
      const name = String(req.query.fileName ?? "file").replace(/[^a-zA-Z0-9._-]/g, "_").slice(-80);
      const body = req.body as Buffer;
      if (!Buffer.isBuffer(body) || body.length === 0) return res.status(400).json({ message: "No file arrived." });
      const key = `studio/${Date.now()}-${crypto.randomBytes(6).toString("hex")}-${name}`;
      try {
        await putRecordingObject(key, body, String(req.get("content-type") || "application/octet-stream").split(";")[0]);
        res.json({ storageKey: key, sizeBytes: body.length });
      } catch (err) {
        console.error("Proxied studio upload failed:", err);
        res.status(502).json({ message: "Storage refused the file. Try again in a moment." });
      }
    },
  );

  app.post("/api/admin/media/upload-url", requireAdmin, async (req, res) => {
    const name = String(req.body?.fileName ?? "file").replace(/[^a-zA-Z0-9._-]/g, "_").slice(-80);
    const key = `studio/${Date.now()}-${crypto.randomBytes(6).toString("hex")}-${name}`;
    // Video, or anything big, goes to R2: Supabase caps a file at ~48MB and a
    // sponsor reel or an episode is past that. Images stay on Supabase, whose
    // public URLs every player can read without a signature.
    const type = String(req.body?.contentType ?? "");
    const size = Number(req.body?.size) || 0;
    const big = type.startsWith("video/") || type.startsWith("audio/") || size > 40 * 1024 * 1024 || /\.(mp4|mov|m4v|webm|mp3|m4a|wav)$/i.test(name);
    try {
      if (big) res.json({ uploadUrl: signedRecordingUpload(key), storageKey: key });
      else res.json(await signedAssetUpload(key));
    } catch (err) {
      console.error("Could not sign a studio upload:", err);
      res.status(502).json({ message: "Couldn't start the upload. Try again in a moment." });
    }
  });

  app.post("/api/admin/media", requireAdmin, async (req, res) => {
    // Two homes, because they have different ceilings. Supabase holds the
    // small stuff and caps a file at 50MB — a limit the bucket cannot be
    // raised above, since the project's own limit wins and refuses the change.
    // A pre-recorded episode is hundreds of megabytes, so those go to R2, the
    // same bucket the recordings use, and are served through
    // /api/assets/:id/file which signs a URL on the way past.
    const uploadedUrl = String(req.body?.uploadedUrl ?? "").trim();
    const storageKey = String(req.body?.storageKey ?? "").trim();
    if (!uploadedUrl && !storageKey) {
      res.status(400).json({ message: "Need an uploaded file." });
      return;
    }
    if (storageKey && !/^studio\/[A-Za-z0-9._\/-]{1,200}$/.test(storageKey)) {
      res.status(400).json({ message: "That storage key isn't one of ours." });
      return;
    }
    if (uploadedUrl && !/^https:\/\/[a-z0-9-]+\.supabase\.co\/storage\/v1\/object\/public\/show-assets\//i.test(uploadedUrl)) {
      res.status(400).json({ message: "That upload didn't come from us. Try again." });
      return;
    }
    const fileName = String(req.body?.fileName ?? "").slice(0, 200);
    const label = String(req.body?.label ?? "").trim().slice(0, 120) || fileName.replace(/\.[^.]+$/, "");
    const kind = (ASSET_KINDS as readonly string[]).includes(String(req.body?.kind)) ? String(req.body.kind) : "Other";
    const created = await storage.createAsset({ durationSeconds: Math.max(0, Math.round(Number(req.body?.durationSeconds) || 0)),
      email: HOUSE_EMAIL,
      kind,
      label,
      fileUrl: uploadedUrl,
      storageKey,
      linkUrl: "",
      fileName,
      sizeBytes: Number(req.body?.sizeBytes) || 0,
    });
    res.status(201).json(created);
  });

  /**
   * Kill the sound coming off the stage without taking anyone off it. The
   * classic use is a guest whose dog starts barking mid-answer: you want them
   * silent on air in one press, not removed from the show.
   */
  app.post("/api/admin/studio/mute-stage", requireAdmin, async (req, res) => {
    if (!isLiveKitConfigured()) {
      res.status(503).json({ message: "No media layer for this event." });
      return;
    }
    const { studio } = await adminStudio(req);
    const muted = req.body?.muted !== false;
    const onStage = (await storage.listStudioParticipants(studio.id)).filter((p) => p.state === "On stage");
    const room = roomName(studio.id);
    let changed = 0;
    for (const p of onStage) {
      try {
        const info = await rooms().getParticipant(room, `p-${p.id}`);
        for (const t of info.tracks) {
          if (t.type === 0 /* AUDIO */) {
            await rooms().mutePublishedTrack(room, `p-${p.id}`, t.sid, muted);
            changed += 1;
          }
        }
      } catch {
        /* they may have dropped between the list and the call */
      }
    }
    res.json({ ok: true, muted, changed });
  });

  // ---- Scenes ---------------------------------------------------------------
  //      A scene is the stage saved as it stands, so during the show it's one
  //      button rather than three decisions.
  // ---- Saved lower thirds ---------------------------------------------------
  //      The cards a producer re-uses all day. Scenes carry their own name bar
  //      for everything on the run of show; this is for the sponsor read and
  //      the "back in five" that come up nine times and should not be retyped.
  app.get("/api/admin/lower-thirds", requireAdmin, async (req, res) => {
    noStore(res);
    const { studio } = await adminStudio(req);
    res.json(await storage.listLowerThirds(studio.id));
  });

  app.post("/api/admin/lower-thirds", requireAdmin, async (req, res) => {
    const parsed = lowerThirdInputSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ message: fromError(parsed.error).toString() });
      return;
    }
    const { studio } = await adminStudio(req);
    res.status(201).json(await storage.createLowerThird({ studioId: studio.id, ...parsed.data }));
  });

  app.patch("/api/admin/lower-thirds/:id", requireAdmin, async (req, res) => {
    const parsed = lowerThirdInputSchema.partial().safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ message: fromError(parsed.error).toString() });
      return;
    }
    const row = await storage.updateLowerThird(Number(req.params.id), parsed.data);
    if (!row) {
      res.status(404).json({ message: "Not found" });
      return;
    }
    res.json(row);
  });

  app.delete("/api/admin/lower-thirds/:id", requireAdmin, async (req, res) => {
    await storage.deleteLowerThird(Number(req.params.id));
    res.json({ ok: true });
  });

  app.get("/api/admin/scenes", requireAdmin, async (req, res) => {
    noStore(res);
    const { studio } = await adminStudio(req);
    const rows = await storage.listScenes(studio.id);
    res.json(await Promise.all(rows.map(async (sc) => ({ ...sc, mediaSeconds: sc.mediaUrl ? await mediaSecondsFor(sc.mediaUrl) : 0 }))));
  });

  /**
   * Add a scene. With `capture: true` it snapshots whatever is on the stage
   * right now; otherwise it takes the card as described — a camera scene, a
   * piece of media, or a countdown.
   */
  // Show day: the running order is fixed. No one drags, adds or deletes a
  // scene (admins too) until it's unlocked here; files and names can still be fixed.
  const clockUntil = async (): Promise<{ sceneId: number; at: string; label: string } | null> => {
    try { const raw = await storage.getSetting("clock_until"); return raw ? JSON.parse(raw) : null; } catch { return null; }
  };
  const scenesLocked = async (req?: Request) => (req as any)?.personalStudio ? false : (await storage.getSetting("scenes_locked")) !== "false";
  const lockedNo = (res: Response) => res.status(423).json({ message: "The scenes are locked for the show. Nothing can be moved, added or deleted." });
  app.get("/api/admin/scenes/lock", requireAdmin, async (req, res) => { noStore(res); res.json({ locked: await scenesLocked(req) }); });
  app.post("/api/admin/scenes/lock", requireAdmin, async (req, res) => {
    if ((req as any).studioHost) return res.status(403).json({ message: "Admins only." });
    await storage.setSetting("scenes_locked", req.body?.locked === false ? "false" : "true");
    res.json({ locked: await scenesLocked(req) });
  });

  app.post("/api/admin/scenes", requireAdmin, async (req, res) => {
    if (await scenesLocked(req)) return lockedNo(res);
    const { studio } = await adminStudio(req);
    const existing = await storage.listScenes(studio.id);

    if (req.body?.capture) {
      const name = String(req.body?.name ?? "").trim().slice(0, 60) || "Scene";
      const playing = studio.stageMediaPlaying && Boolean(studio.stageMediaUrl);
      res.status(201).json(
        await storage.createScene({
          studioId: studio.id,
          name,
          kind: playing ? "media" : "camera",
          sortIndex: existing.length ? Math.min(...existing.map((sc) => sc.sortIndex)) - 1 : 0,
          mediaUrl: playing ? studio.stageMediaUrl : "",
          mediaKind: studio.stageMediaKind,
          mediaLabel: studio.stageMediaLabel,
        }),
      );
      return;
    }

    const parsed = sceneInputSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ message: fromError(parsed.error).toString() });
      return;
    }
    const v = parsed.data;
    if (v.kind === "media" && !v.mediaUrl) {
      res.status(400).json({ message: "A media scene needs a file or a link." });
      return;
    }
    // A scene made by hand goes to the top, where the producer is looking;
    // one made from the agenda keeps the agenda's order, at the end.
    const top = existing.length ? Math.min(...existing.map((sc) => sc.sortIndex)) - 1 : 0;
    const created = await storage.createScene({ studioId: studio.id, sortIndex: v.runItemId ? existing.length : top, ...v });
    // Duplicate and paste land right under the scene they came from.
    const afterId = Number(req.body?.afterId);
    if (afterId && existing.some((sc) => sc.id === afterId)) {
      const ids = existing.map((sc) => sc.id);
      ids.splice(ids.indexOf(afterId) + 1, 0, created.id);
      await storage.reorderScenes(studio.id, ids);
    }
    res.status(201).json(created);
  });

  app.patch("/api/admin/scenes/:id", requireAdmin, async (req, res) => {
    const scene = await storage.getScene(Number(req.params.id));
    if (!scene) {
      res.status(404).json({ message: "Not found" });
      return;
    }
    const parsed = scenePatchSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ message: fromError(parsed.error).toString() });
      return;
    }
    // Only the fields that were sent: the schema's defaults would otherwise
    // blank the rest (a thumbnail-only update once wiped a scene's video).
    const sent = new Set(Object.keys(req.body ?? {}));
    const patch = Object.fromEntries(Object.entries(parsed.data).filter(([k]) => sent.has(k)));
    res.json(await storage.updateScene(scene.id, patch));
  });

  /** Drag-and-drop, or the up/down buttons: the rail sends the order it wants. */
  app.post("/api/admin/scenes/reorder", requireAdmin, async (req, res) => {
    if (await scenesLocked(req)) return lockedNo(res);
    const { studio } = await adminStudio(req);
    const ids = (Array.isArray(req.body?.ids) ? req.body.ids : []).map(Number).filter(Number.isFinite);
    res.json(await storage.reorderScenes(studio.id, ids));
  });

  app.delete("/api/admin/scenes/:id", requireAdmin, async (req, res) => {
    if (await scenesLocked(req)) return lockedNo(res);
    const id = Number(req.params.id);
    const scene = await storage.getScene(id);
    await storage.deleteScene(id);
    // Otherwise the studio goes on pointing at a scene that no longer exists,
    // and the rail has nothing to mark as on air.
    if (scene) {
      const studio = await storage.getStudioById(scene.studioId);
      if (studio?.currentSceneId === id) await storage.updateStudio(studio.id, { currentSceneId: 0 });
    }
    res.json({ ok: true });
  });

  /** Auto-generate one scene per run-of-show item. Idempotent: existing scenes
   *  with the same name are skipped, not duplicated. */
  app.post("/api/admin/scenes/generate", requireAdmin, async (req, res) => {
    if (await scenesLocked(req)) return lockedNo(res);
    const { studio } = await adminStudio(req);
    const items = await storage.listRunOfShow(studio.eventId);
    const existing = await storage.listScenes(studio.id);
    const existingNames = new Set(existing.map((s) => s.name));
    let created = 0;
    for (let i = 0; i < items.length; i++) {
      const r = items[i];
      if (existingNames.has(r.title)) continue;
      await storage.createScene({
        studioId: studio.id,
        name: r.title,
        sortIndex: existing.length + created,
        kind: r.mediaUrl ? "media" : "camera",
        mediaUrl: r.mediaUrl || "",
        mediaKind: r.mediaKind || "video",
        mediaLabel: r.mediaLabel || "",
        // The times come with them. That is what lets the rail stand in for
        // the rundown rather than sit beside it.
        startAtUtc: r.startAtUtc || "",
        runItemId: r.id,
      });
      created++;
    }
    res.json({ created, total: items.length });
  });

  /** A LIVE stage studio's rail, rebuilt from its approved run of show (Packet B). Packet A calls syncStageScenes
   *  itself on approval; this is the same thing by hand. 409 for a studio with no stage (Radio, the Marathon). */
  app.post("/api/admin/scenes/sync-stage", requireAdmin, async (req, res) => {
    if (await scenesLocked(req)) return lockedNo(res);
    const { studio } = await adminStudio(req);
    if (!(await stageOfStudio(studio.id))) return res.status(409).json({ message: "This studio doesn't run a stage." });
    res.json(await syncStageScenes(studio.id));
  });

  /**
   * Pre-flight for a LIVE stage studio (run of show v2, L8): the transition and break videos on its rail, for the
   * console to play once each before the show. { stage: false } for a studio with no stage (Radio, the Marathon).
   */
  app.get("/api/admin/studio/preflight", requireAdmin, async (req, res) => {
    noStore(res);
    const { studio } = await adminStudio(req);
    if (!(await stageOfStudio(studio.id))) return res.json({ stage: false, items: [] });
    const rows = new Map((await storage.listRunOfShow(studio.eventId)).map((r) => [r.id, r]));
    const items = (await storage.listScenes(studio.id))
      .filter((sc) => sc.mediaUrl && sc.mediaKind !== "image" && sc.runItemId && ["transition", "break"].includes(rows.get(sc.runItemId)?.part ?? ""))
      .map((sc) => ({ sceneId: sc.id, name: sc.name, part: rows.get(sc.runItemId!)!.part, url: sc.mediaUrl.startsWith("/") && !sc.mediaUrl.startsWith("//") ? `${PUBLIC_ORIGIN}${sc.mediaUrl}` : sc.mediaUrl }));
    res.json({ stage: true, items });
  });

  /** Create a scene from a specific run-of-show item. */
  app.post("/api/admin/scenes/from-agenda", requireAdmin, async (req, res) => {
    if (await scenesLocked(req)) return lockedNo(res);
    const { studio } = await adminStudio(req);
    const runItemId = Number(req.body?.runItemId);
    const item = await storage.getRunItem(runItemId);
    if (!item) return res.status(404).json({ message: "Agenda item not found" });
    const existing = await storage.listScenes(studio.id);
    const scene = await storage.createScene({
      studioId: studio.id,
      name: req.body?.name || item.title,
      sortIndex: existing.length,
      kind: item.mediaUrl ? "media" : "camera",
      mediaUrl: item.mediaUrl || "",
      mediaKind: item.mediaKind || "video",
      mediaLabel: item.mediaLabel || "",
      startAtUtc: item.startAtUtc || "",
      runItemId: item.id,
    });
    res.status(201).json(scene);
  });

  /**
   * The lower third a scene carries, as a studio patch.
   *
   * Taking a scene sets the banner to the scene's, and a scene with no banner
   * takes the banner off. That is the point of binding them: the name bar is
   * part of the look, so it changes when the look does, and a producer never
   * has to remember to pull down the last one. The ad-lib box writes the same
   * two fields directly, and is overwritten by the next take — which is what
   * an ad-lib should be.
   */
  /** The layout and background a scene brings, when it has saved one. */
  function lookFor(scene: SceneRow) {
    return {
      ...(scene.stageLayout ? { stageLayout: scene.stageLayout } : {}),
      ...(scene.backgroundUrl === "none"
        ? { backgroundVisible: false }
        : scene.backgroundUrl
          ? { backgroundUrl: scene.backgroundUrl, backgroundVisible: true }
          : {}),
    };
  }

  function bannerFor(scene: SceneRow) {
    return {
      bannerTitle: scene.bannerTitle ?? "",
      bannerSubtitle: scene.bannerSubtitle ?? "",
      bannerVisible: Boolean(scene.bannerTitle),
    };
  }

  /**
   * Crew: an admin, someone on the event's team, or an address on the
   * studio_crew_emails setting. Crew get into the green room without a slot
   * and can take scenes from it — the organisers' own eyes-on account, for
   * one — without being handed the whole console.
   */
  async function isCrew(req: Request, eventId: number): Promise<boolean> {
    const adminEmail = getAdminEmail(req);
    if (adminEmail && (await storage.isAdminEmail(adminEmail))) return true;
    const host = (getSessionEmail(req) ?? "").trim().toLowerCase();
    if (!host) return false;
    const listed = ((await storage.getSetting("studio_crew_emails")) ?? "").split(/[,\s]+/).map((e) => e.trim().toLowerCase()).filter(Boolean);
    if (listed.includes(host)) return true;
    if ((await studioHostEmails(eventId)).includes(host)) return true;
    return (await storage.listEventTeam(eventId)).some((m) => m.email.trim().toLowerCase() === host);
  }

  /** One click during the show: put the stage back the way this scene had it. */
  /** Who holds the desk at a moment: the co-host with that hour, by name and face. */
  /**
   * The day as Alex should know it: every show in order with its Eastern
   * time, who's on, live or recorded, and who's at the desk each hour.
   * Riccoh opens and closes; the desk between shows is the co-host of that
   * hour (or Alex, recorded, when nobody holds it). Cached five minutes.
   */
  let runningOrderCache: { at: number; text: string } | null = null;
  async function runningOrderText(ev: Awaited<ReturnType<typeof storage.getFeaturedEvent>>): Promise<string> {
    if (runningOrderCache && Date.now() - runningOrderCache.at < 5 * 60_000) return runningOrderCache.text;
    const et = (ms: number) => new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", timeZone: "America/New_York" }).format(new Date(ms)) + " ET";
    const start = Date.parse(ev.startAtUtc);
    const rows = (await storage.listSignups(ev.id)).filter((x) => x.status !== "cancelled").sort((a, b) => a.slotIndex - b.slotIndex);
    const sponsorOf = await sponsorsBySignup(ev.id).catch(() => new Map());
    const lines: string[] = [];
    for (const sg of rows) {
      const t = start + sg.slotIndex * ev.slotMinutes * 60_000;
      const co = sg.coHostEmail ? (await storage.getProfileByEmail(sg.coHostEmail.trim().toLowerCase()).catch(() => undefined))?.hostName?.trim() : "";
      const who = [sg.hostName.trim(), co].filter(Boolean).join(" with ");
      lines.push(`${et(t)}: ${sg.podcastName.trim()}${who && who !== sg.podcastName.trim() ? `, ${who}` : ""}${sg.branch && !/not applicable/i.test(sg.branch) ? ` (${sg.branch})` : ""}, ${sg.showFormat === "prerecorded" ? "recorded" : "live"}${sponsorOf.get(sg.id) ? `, presented by ${sponsorOf.get(sg.id)!.name}` : ""}`);
    }
    const desks: string[] = [];
    for (let h = 0; h < ev.durationHours; h++) {
      const at = new Date(start + h * 3600_000).toISOString();
      const d = await deskHostFor(ev.id, at).catch(() => null);
      desks.push(`${et(start + h * 3600_000)} hour: ${d && !/^michael\b/i.test(d.name) ? d.name : "Alex (recorded hand-offs)"}`);
    }
    const open = rows.find((x) => /welcoming|opening/i.test(x.podcastName));
    const close = rows.find((x) => /closing/i.test(x.podcastName));
    const riccoh = `Host Riccoh Player (USMC, Retired) is on air for the opening${open ? ` (${open.podcastName.trim()}, ${et(start + open.slotIndex * ev.slotMinutes * 60_000)})` : ""} and the closing${close ? ` (${close.podcastName.trim()}, ${et(start + close.slotIndex * ev.slotMinutes * 60_000)})` : ""}. In between, the desk co-host of each hour thanks each show and introduces the next.`;
    const text = `THE RUNNING ORDER (Monday; each show has ${ev.slotMinutes} minutes, about ${ev.onAirMinutes} on air then a hand-off;):\n${lines.join("\n")}\n\n${riccoh}\nDesk co-host by hour:\n${desks.join("\n")}\nShow sponsors: ${Array.from(new Set(Array.from(sponsorOf.values()).map((x) => x.name))).join(", ") || "none listed"}. Partner: streaming live on LiveOne too.\nWatch free at /watch.`;
    runningOrderCache = { at: Date.now(), text };
    return text;
  }

  async function deskHostFor(eventId: number, atUtc: string): Promise<{ name: string; photoUrl: string; email: string } | null> {
    const ev = await storage.getEventById(eventId);
    if (!ev || !atUtc) return null;
    const block = Math.floor((Date.parse(atUtc) - Date.parse(ev.startAtUtc)) / (COHOST_BLOCK_MINUTES * 60_000));
    const claim = (await storage.listCohostSlots(eventId)).find((c) => c.blockIndex === block);
    if (!claim) return null;
    const email = claim.email.trim().toLowerCase();
    const sg = (await storage.listSignups(eventId)).find((x) => x.status !== "cancelled" && x.email.trim().toLowerCase() === email);
    // The desk shows the person: their profile photo, not the show's artwork
    // (Dr. Brown's booking photo is the Slow Drift logo).
    const prof = await storage.getProfileByEmail(email).catch(() => undefined);
    if (sg) return { name: sg.hostName, photoUrl: prof?.photoUrl || sg.photoUrl, email };
    if (prof) return { name: prof.hostName, photoUrl: prof.photoUrl, email };
    const member = (await storage.listEventTeam(eventId)).find((m) => m.email.trim().toLowerCase() === email);
    return member ? { name: member.name, photoUrl: member.photoUrl, email } : null;
  }

  /**
   * A desk hand-off between two shows: who to thank (the segment just before,
   * with a QR code to their page), who holds the desk, and what's next. The
   * co-host of the next show's hour takes the hand-off into it (Amy at 3:55
   * for her 4 o'clock); with nobody that hour, whoever holds this one.
   */
  async function handoffFor(eventId: number, row: RunItemRow): Promise<{ desk: Awaited<ReturnType<typeof deskHostFor>>; thanks: StageThanks | null }> {
    const rows = await storage.listRunOfShow(eventId);
    const at = rows.findIndex((r) => r.id === row.id);
    const prev = at > 0 ? rows.slice(0, at).reverse().find((r) => r.kind === "Segment") : undefined;
    const next = at >= 0 ? rows.slice(at + 1).find((r) => r.kind === "Segment") : undefined;
    // After the last show there's nothing to hand to: Riccoh closes the day himself.
    const desk = next ? (await deskHostFor(eventId, next.startAtUtc)) ?? (await deskHostFor(eventId, row.startAtUtc)) : null;
    const sg = prev?.signupId ? await storage.getSignupById(prev.signupId) : undefined;
    if (!sg || sg.status === "cancelled" || !sg.hostName.trim()) return { desk, thanks: null };
    const co = sg.coHostEmail ? await storage.getProfileByEmail(sg.coHostEmail.trim().toLowerCase()).catch(() => undefined) : undefined;
    const nextSg = next?.signupId ? await storage.getSignupById(next.signupId) : undefined;
    const time = (iso: string) => new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", timeZone: "America/New_York" }).format(new Date(iso));
    return {
      desk,
      thanks: {
        name: [sg.hostName.trim(), co?.hostName?.trim()].filter(Boolean).join(" & "),
        show: sg.podcastName.trim(),
        photoUrl: sg.photoUrl,
        photo2Url: co?.photoUrl ?? "",
        qrUrl: (await publishedBioUrl(sg.email).catch(() => "")) || `${PUBLIC_ORIGIN}/agenda?slot=${sg.slotIndex}`,
        deskName: desk?.name ?? "",
        deskPhoto: desk?.photoUrl ?? "",
        next: nextSg && nextSg.status !== "cancelled" && next ? `${time(next.startAtUtc)} ET · ${nextSg.podcastName.trim()} with ${nextSg.hostName.trim()}` : "",
      },
    };
  }

  /** How this scene moves on: its own setting, else the studio's. */
  const transitionOf = (studio: StudioRow, scene?: SceneRow | null) => (scene?.transition || studio.transitionMode || "auto") as "auto" | "manual";
  /** Anyone live on stage who isn't the producer's own console. */
  async function liveOnStage(studioId: number) {
    return (await storage.listStudioParticipants(studioId)).filter((p) => p.state === "On stage" && withPresence(p) && !p.clientKey.startsWith("admin:"));
  }
  async function markDone(studioId: number, by: string) {
    const studio = await storage.getStudioById(studioId);
    if (!studio?.currentSceneId) return { done: true, advanced: false };
    await storage.updateStudio(studio.id, { doneSceneId: studio.currentSceneId });
    const list = await storage.listScenes(studio.id);
    const cur = list.find((x) => x.id === studio.currentSceneId);
    const next = list[list.findIndex((x) => x.id === studio.currentSceneId) + 1];
    if (!next || transitionOf(studio, cur) === "manual") return { done: true, advanced: false, by };
    const r = await applyScene(next.id, "done");
    return { done: true, advanced: r.status === 200, sceneId: next.id, by };
  }

  /**
   * Take a scene and write it down: the scene-take log, and the run of
   * show's actual times (a segment's start when it goes on, its minutes when
   * the next thing replaces it).
   */
  async function applyScene(sceneId: number, how = "press"): Promise<{ status: number; body: unknown }> {
    const r = await applySceneNow(sceneId);
    if (r.status === 200) await logSceneTake(sceneId, how).catch((err) => console.error("Scene-take log failed:", err));
    // A new scene on a stage studio ends any "clip finished" hold (run of show v2).
    if (r.status === 200) {
      const sc = await storage.getScene(sceneId);
      if (sc && (await stageOfStudio(sc.studioId))) await storage.setSetting(stageHeldKey(sc.studioId), "").catch(() => {});
    }
    return r;
  }
  async function applySceneNow(sceneId: number): Promise<{ status: number; body: unknown }> {
    const scene = await storage.getScene(sceneId);
    if (!scene) return { status: 404, body: { message: "Not found" } };
    const studio = await storage.getStudioById(scene.studioId);
    if (!studio) return { status: 404, body: { message: "Not found" } };
    // A scene with a picture of its own and nothing to roll shows the
    // picture: the producer put it there to be seen, and a card that showed
    // a dog on the rail and nothing on the stage was a promise not kept.
    const mediaUrl = scene.mediaUrl || scene.thumbUrl || "";
    const mediaKind = scene.mediaUrl ? scene.mediaKind : "image";
    // A scene built from an agenda row still does everything taking that row
    // did — the right podcaster on stage, everyone else off. That is what lets
    // the rail replace the rundown instead of sitting beside it.
    if (scene.runItemId) {
      const row = await storage.getRunItem(scene.runItemId);
      if (row) {
        // A hand-off with a live co-host at the desk is a slide first: thanks to
        // the speaker who just finished, and the co-host adds themselves to it.
        const handoff = row.kind === "Handoff" ? await handoffFor(studio.eventId, row) : null;
        const rule = scene.stageOnTake || studio.stageOnTake || "smart";
        const taken = await takeRunRow(studio, row, { keepPeople: scene.withPeople || rule === "keep", hostsAddThemselves: Boolean(handoff?.desk && handoff.thanks) });
        await bringScenePeople(studio, scene, rule === "clear");
        const who = row.signupId ? await storage.getSignupById(row.signupId) : undefined;
        const sponsor = row.signupId ? (await sponsorsBySignup(studio.eventId)).get(row.signupId) : undefined;
        // A podcaster's segment names them at the bottom of the frame without
        // anyone typing it: the host (and co-host, when there is one) over the
        // show's name. A banner written on the scene still wins.
        let banner = bannerFor(scene);
        if (!banner.bannerTitle && who && row.kind === "Segment" && who.hostName.trim()) {
          const co = who.coHostEmail ? await storage.getProfileByEmail(who.coHostEmail.trim().toLowerCase()).catch(() => undefined) : undefined;
          const names = [who.hostName.trim(), co?.hostName?.trim()].filter(Boolean).join(" & ");
          banner = { bannerTitle: names, bannerSubtitle: who.podcastName.trim(), bannerVisible: true };
        }
        // A pre-recorded episode plays with no name bar, so it reads as live (Andrew, 5 Oct).
        if (row.kind === "Segment" && scene.mediaUrl) banner = { ...banner, bannerVisible: false };
        // The desk scene: the card is whoever holds that hour as co-host,
        // so the stage says who is talking rather than nobody.
        // A hand-off that plays Alex's recorded clip is hers, not Michael's: her name on the bar.
        const deskRaw = row.kind === "Handoff" && !who ? handoff?.desk ?? null : null;
        // Whoever holds the hour, a hand-off playing Alex's clip is Alex's (Amy's name was on the 10:25).
        // The words on screen: the Marathon's, or the production's on a LIVE stage with live:console on (Packet B).
        const words = await consoleText(studio.id);
        const desk = row.kind === "Handoff" && !who && scene.mediaUrl ? { name: words.aiName, photoUrl: words.aiPhoto, email: "" } : deskRaw;
        // The booking's co-host on the card too: both names, both faces.
        const whoCo = who?.coHostEmail ? await storage.getProfileByEmail(who.coHostEmail.trim().toLowerCase()).catch(() => undefined) : undefined;
        const rowMedia = handoff?.thanks && !scene.mediaUrl ? "" : mediaUrl;
        const withScene = await storage.updateStudio(studio.id, {
          currentSceneId: scene.id,
          stageThanks: handoff?.thanks
            ? JSON.stringify(handoff.thanks)
            : row.kind === "Intro" && who && who.hostName.trim()
              // An intro is a slide too: who's coming up, their face and QR, so
              // a co-host introducing them has it beside them on stage.
              ? JSON.stringify({
                  kind: "upnext",
                  name: [who.hostName.trim(), whoCo?.hostName?.trim()].filter(Boolean).join(" & "),
                  show: who.podcastName.trim(),
                  photoUrl: who.photoUrl,
                  photo2Url: whoCo?.photoUrl ?? "",
                  qrUrl: (await publishedBioUrl(who.email).catch(() => "")) || `${PUBLIC_ORIGIN}/agenda?slot=${who.slotIndex}`,
                  deskName: "",
                  deskPhoto: "",
                  next: sponsor?.name ?? "",
                  nextLabel: "Presented by",
                } satisfies StageThanks)
              : "",
          brbOn: false,
          stageCardName: who ? [who.hostName.trim(), whoCo?.hostName?.trim()].filter(Boolean).join(" & ") : desk?.name ?? "",
          stageCardShow: who?.podcastName?.trim() ?? (desk ? "Co-host · at the desk" : ""),
          stageCardPhoto: [who?.photoUrl ?? desk?.photoUrl ?? "", whoCo?.photoUrl ?? ""].filter(Boolean).join(" "),
          stageCardSponsor: sponsor?.name ?? "",
          stageCardSponsorLogo: sponsor?.logoUrl ?? "",
            currentSceneTakenAtUtc: new Date().toISOString(),
          countdownEndsAtUtc: "",
          countdownLabel: "",
          // A scene carrying a file rolls it, agenda row or not. This branch
          // returns before the patch below, so a pre-recorded segment used to
          // move everybody into place and then sit on the cameras with the
          // episode still in the library.
          // A hand-off is its thank-you slide: the card's picture is for the
          // rail, and full screen it covered the slide. A real clip still plays.
          stageMediaUrl: rowMedia,
          stageMediaKind: mediaKind,
          stageMediaLabel: scene.mediaUrl ? scene.mediaLabel : "",
          stageMediaPlaying: Boolean(rowMedia),
          // A co-host still on stage sits beside the clip rather than under it.
          stageMediaPeople: Boolean((scene.withPeople || taken.keptHosts > 0) && rowMedia),
          ...lookFor(scene),
          ...banner,
          // The sponsor rides on the lower third too, when there is one.
          ...(sponsor && banner.bannerTitle ? { bannerSubtitle: [banner.bannerSubtitle, `Presented by ${sponsor.name}`].filter(Boolean).join(" · ") } : {}),
          // At the desk the lower third is the co-host's name. Not over Alex's
          // own clips: she's on screen, and the bar covered the slides.
          ...(desk && !banner.bannerTitle && !(row.kind === "Handoff" && scene.mediaUrl) ? { bannerTitle: desk.name, bannerSubtitle: `${/^michael\b/i.test(desk.name) ? "Producer" : "Co-host"} · ${words.brand}`, bannerVisible: true } : {}),
        });
        if (withScene) {
          const ev = await storage.getEventById(studio.eventId);
          await syncRoomMetadata(roomName(studio.id), studioMeta(ev?.name ?? "", withScene, ev));
        }
        await kickSegments(studio.id);
        return { status: 200, body: { ...withScene, moved: taken.moved, missing: taken.missing } };
      }
    }

    // The stage rule: clear sends everyone back to the green room first;
    // either way the scene's own people come on with it.
    await bringScenePeople(studio, scene, (scene.stageOnTake || studio.stageOnTake) === "clear");
    // A host or co-host on stage keeps the stage: a clip or picture plays beside them.
    const hostOnStage = await (async () => {
      const hs = await showHosts();
      return (await storage.listStudioParticipants(studio.id)).some((p) => p.state === "On stage" && withPresence(p) && isShowHost(p, hs));
    })();
    const patch =
      scene.kind === "countdown"
        ? {
            ...bannerFor(scene),
            stageMediaPlaying: false,
            stageCardName: "",
            stageCardShow: "",
            stageCardPhoto: "",
            stageCardSponsor: "",
            stageCardSponsorLogo: "",
            stageThanks: "",
            brbOn: false,
            currentSceneId: scene.id,
            currentSceneTakenAtUtc: new Date().toISOString(),
            // Stored as the moment it hits zero, so every viewer counts down
            // against their own clock and nothing has to be ticked at them.
            countdownEndsAtUtc: new Date(Date.now() + scene.countdownSeconds * 1000).toISOString(),
            countdownLabel: scene.name,
          }
        : {
            ...bannerFor(scene),
            stageMediaUrl: mediaUrl,
            stageMediaKind: mediaKind,
            stageMediaLabel: scene.mediaUrl ? scene.mediaLabel : "",
            // A scene with no media and no picture is "back to the cameras".
            stageMediaPlaying: Boolean(mediaUrl),
            stageMediaPeople: Boolean((scene.withPeople || hostOnStage) && mediaUrl),
            ...lookFor(scene),
            stageCardName: "",
            stageCardShow: "",
            stageCardPhoto: "",
            stageCardSponsor: "",
            stageCardSponsorLogo: "",
            stageThanks: "",
            brbOn: false,
            currentSceneId: scene.id,
            currentSceneTakenAtUtc: new Date().toISOString(),
            countdownEndsAtUtc: "",
            countdownLabel: "",
          };
    const updated = await storage.updateStudio(studio.id, patch);
    if (updated) {
      const ev = await storage.getEventById(studio.eventId);
      await syncRoomMetadata(roomName(studio.id), studioMeta(ev?.name ?? "", updated, ev));
    }
    await kickSegments(studio.id);
    return { status: 200, body: updated };
  }

  app.post("/api/admin/scenes/:id/apply", requireAdmin, async (req, res) => {
    // Locked for the show: only the producer's own admin sign-in takes scenes,
    // so a co-host's click can't reset who's on stage (5 Oct, twice).
    if ((req as any).studioHost && (await scenesLocked(req))) return res.status(423).json({ message: "Scenes are run by the producer tonight. Message the team if you need a change." });
    const r = await applyScene(Number(req.params.id));
    res.status(r.status).json(r.body);
  });

  /** For the scene rail: who holds the desk at each hand-off, by run-of-show row. */
  app.get("/api/admin/run-of-show/desks", requireAdmin, async (req, res) => {
    noStore(res);
    const allowed: number[] | undefined = (req as any).studioHost || (req as any).eventAdmin ? (req as any).studioHostEvents : undefined;
    const legacy = async () => { const id = Number(req.query.eventId) || (await storage.getFeaturedEvent()).id; return allowed && !allowed.includes(id) ? allowed[0] : id; };
    // As GET /api/admin/run-of-show: a console that names its studio reads that studio's own event (30 Nov: it read
    // the featured event's desks for a LIVE studio, the one run-of-show fallback counted that week).
    const eventId = !Number(req.query.eventId) && Number(req.query.studioId)
      ? (await adminStudio(req)).studio.eventId
      : await rosEventId(req, legacy);
    const ev = await storage.getEventById(eventId);
    if (!ev) return res.json({});
    const rows = await storage.listRunOfShow(eventId);
    const byBlock = new Map<number, Awaited<ReturnType<typeof deskHostFor>>>();
    const deskAt = async (iso: string) => {
      const b = Math.floor((Date.parse(iso) - Date.parse(ev.startAtUtc)) / (COHOST_BLOCK_MINUTES * 60_000));
      if (!byBlock.has(b)) byBlock.set(b, await deskHostFor(eventId, iso));
      return byBlock.get(b) ?? null;
    };
    // With no co-host at the desk, it's Michael's: the producer runs that hand-off.
    const team = await storage.listEventTeam(eventId).catch(() => []);
    const tm = team.find((m) => /michael/i.test(m.name));
    // Sent and shown on the new spelling; his profile or desk login may still carry the old one (27 Nov), so match either.
    const prodEmail = (tm?.email || "michael@militaryvoices.ai").trim().toLowerCase();
    const prodProfile = tm?.photoUrl ? undefined
      : (await storage.getProfileByEmail(prodEmail).catch(() => undefined))
        ?? (oldSpelling(prodEmail) ? await storage.getProfileByEmail(oldSpelling(prodEmail)).catch(() => undefined) : undefined);
    const producer = { name: "Michael", photoUrl: tm?.photoUrl || prodProfile?.photoUrl || "", email: prodEmail, role: "producer" as const };
    const out: Record<number, { name: string; photoUrl: string; email: string; role: "cohost" | "producer" }> = {};
    // Hand-offs that play Alex's recorded clip show her, not Michael.
    const st = await storage.getOrCreateStudio(eventId);
    const alexRows = new Set((await storage.listScenes(st.id)).filter((x) => x.runItemId && x.mediaUrl).map((x) => x.runItemId));
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      if (row.kind !== "Handoff") continue;
      const next = rows.slice(i + 1).find((r) => r.kind === "Segment");
      if (!next) continue;
      const desk = (await deskAt(next.startAtUtc)) ?? (await deskAt(row.startAtUtc));
      const mine = !desk || sameMailbox(desk.email, prodEmail);
      out[row.id] = alexRows.has(row.id)
        ? { name: "Alex", photoUrl: "/alex.jpg", email: "", role: "cohost" }
        : mine
          ? { ...producer, photoUrl: producer.photoUrl || desk?.photoUrl || "" }
          : { ...desk, role: "cohost" };
    }
    res.json(out);
  });

  /** The scene pair is a show's segment into a hand-off that a live co-host holds. */
  async function liveHandoffAfter(studio: StudioRow, cur: SceneRow, next: SceneRow): Promise<{ row: RunItemRow; deskName: string } | null> {
    if (!cur.runItemId || !next.runItemId) return null;
    const [a, b] = await Promise.all([storage.getRunItem(cur.runItemId), storage.getRunItem(next.runItemId)]);
    if (a?.kind !== "Segment" || b?.kind !== "Handoff") return null;
    const { desk, thanks } = await handoffFor(studio.eventId, b);
    return desk && thanks ? { row: b, deskName: desk.name } : null;
  }

  /**
   * Alex at the desk, recorded: a hand-off scene that carries her clip (no
   * co-host that hour), then the next show's intro scene with her intro clip.
   * Segment → her hand-off at the hand-off time; her hand-off → her intro at
   * the intro's time (the clip has long ended and is holding on its card).
   */
  async function alexAfter(cur: SceneRow, next: SceneRow): Promise<{ row: RunItemRow; step: "handoff" | "intro" } | null> {
    if (!cur.runItemId || !next.runItemId || !next.mediaUrl) return null;
    const [a, b] = await Promise.all([storage.getRunItem(cur.runItemId), storage.getRunItem(next.runItemId)]);
    if (a?.kind === "Segment" && b?.kind === "Handoff") return { row: b, step: "handoff" };
    if (a?.kind === "Handoff" && b?.kind === "Intro" && cur.mediaUrl) return { row: b, step: "intro" };
    return null;
  }

  /**
   * The console's heartbeat during the show: when a segment's time is up and
   * the next scene is a hand-off a live co-host holds, take the thank-you
   * slide. Never over somebody talking: it holds while the stage is speaking,
   * and past three minutes over it tells the producer instead. A pre-recorded
   * show switches when its file ends (the route above), not on the clock.
   */
  /**
   * A show running to a new end time: the clocks (console, green room, the
   * wrap-up banner) count down to it instead of to the next scene's planned
   * start, for as long as that scene is on. {sceneId: 0} clears it.
   */
  app.post("/api/admin/studio/clock-until", requireAdmin, async (req, res) => {
    const sceneId = Number(req.body?.sceneId) || 0;
    const at = String(req.body?.at ?? "");
    if (sceneId && !Number.isFinite(Date.parse(at))) return res.status(400).json({ message: "Need a time." });
    const v = sceneId ? { sceneId, at: new Date(at).toISOString(), label: String(req.body?.label ?? "").trim().slice(0, 80) || "the wrap" } : null;
    await storage.setSetting("clock_until", v ? JSON.stringify(v) : "");
    res.json(v ?? { cleared: true });
  });

  /**
   * A message from the producer that pops up across the top of every studio and
   * green room screen until it's closed. `to` (an email) narrows it to one person.
   * Guests missed emails all day on 5 Oct; this is the one place they look.
   */
  // One notice per studio, so two events running at once never see each
  // other's messages. (The old global key is still read as a fallback.)
  const noticeKey = (studioId: number) => `studio_notice:${studioId}`;
  app.get("/api/studio/notice", async (req, res) => {
    noStore(res);
    const found = await studioForSlug(typeof req.query.slug === "string" ? req.query.slug : undefined, numParam(req.query.studioId), req).catch(() => null);
    const raw = (found ? await storage.getSetting(noticeKey(found.studio.id)) : "") || (await storage.getSetting("studio_notice"));
    let notice: { cue?: string; at?: string } | null = null;
    try { notice = raw ? JSON.parse(raw) : null; } catch { notice = null; }
    // A cue ("you're live") is for that moment only: nobody arriving later hears it.
    if (notice?.cue && Date.now() - Date.parse(notice.at ?? "") > 45_000) notice = null;
    res.json({ notice });
  });
  app.post("/api/admin/studio/notice", requireAdmin, async (req, res) => {
    const text = String(req.body?.text ?? "").trim().slice(0, 400);
    let to = String(req.body?.to ?? "").trim().toLowerCase();
    const cue = req.body?.cue === "live" ? "live" : "";
    const { studio } = await adminStudio(req);
    // "stage" and "greenroom" mean whoever is there now, by email: a guest's
    // page can't tell which room the producer meant once it has joined.
    const audience = to === "stage" ? "On stage" : to === "greenroom" ? "Green room" : "";
    if (audience) {
      to = (await storage.listStudioParticipants(studio.id)).filter((p) => p.state === audience && withPresence(p) && p.email && !p.clientKey.startsWith("admin:")).map((p) => p.email.trim().toLowerCase()).join(",");
      if (!to) return res.status(409).json({ message: audience === "On stage" ? "Nobody is on stage." : "Nobody is in the green room." });
    }
    // The go signal counts down on their screen first: "You're live in 5, 4…".
    const countdown = cue ? Math.max(0, Math.min(15, Number(req.body?.countdown ?? 5) || 0)) : 0;
    const now = Date.now();
    const from = String(req.body?.from ?? "").trim().slice(0, 40) || "the producer";
    const v = text ? { id: now, text, to, cue, countdown, from, liveAt: new Date(now + countdown * 1000).toISOString(), at: new Date(now).toISOString() } : null;
    await storage.setSetting(noticeKey(studio.id), v ? JSON.stringify(v) : "");
    await storage.setSetting("studio_notice", "");
    res.json(v ?? { cleared: true });
  });

  /** Producer's switch: "off" stops the console taking any scene by itself (a show running long). */
  // Kept for the console's old switch: now this studio's own transition mode,
  // so turning it off for one event never turns it off for another.
  app.post("/api/admin/studio/auto-take", requireAdmin, async (req, res) => {
    const { studio } = await adminStudio(req);
    await storage.updateStudio(studio.id, { transitionMode: req.body?.on === false ? "manual" : "auto" });
    res.json({ on: req.body?.on !== false });
  });

  app.post("/api/admin/studio/auto-tick", requireAdmin, async (req, res) => {
    noStore(res);
    const { studio } = await adminStudio(req);
    const list = await storage.listScenes(studio.id);
    const i = list.findIndex((x) => x.id === studio.currentSceneId);
    const cur = i >= 0 ? list[i] : undefined;
    const next = i >= 0 ? list[i + 1] : undefined;
    if (!cur) return res.json({ action: "none" });
    // A LIVE stage studio never cuts on the clock (Packet B, 27 Nov): at the session's zero the console asks
    // "Are they done?", and only that press (or the producer taking a scene) moves on. Radio and the Marathon
    // studios have no stage and carry on below, unchanged.
    if (await stageOfStudio(studio.id)) {
      // A file part that has played to its end holds (L9): the same button, worded for it, takes the next part.
      if (cur.mediaUrl && studio.doneSceneId !== cur.id && (await storage.getSetting(stageHeldKey(studio.id))) === String(cur.id)) {
        const row = cur.runItemId ? await storage.getRunItem(cur.runItemId) : undefined;
        const title = (row?.title || cur.name || "The clip").trim();
        return res.json({ action: "ask-done", why: `${title} has finished. Take the next part when you're ready.`, label: "Clip finished · next part →", deskName: "", at: new Date().toISOString() });
      }
      const up = await stageTimeUp(studio, cur, next);
      return res.json(up ? { action: "ask-done", why: up.why, deskName: "", at: up.at } : { action: "none" });
    }
    if (!next) return res.json({ action: "none" });
    if (transitionOf(studio, cur) === "manual") return res.json({ action: "none" });
    // Nothing moves on the clock while anyone live is on stage: only their
    // "We're done" (or the producer's press) does. The console says so.
    const live = (await liveOnStage(studio.id)).length;
    if (live && studio.doneSceneId !== cur.id) return res.json({ action: "wait-done", why: `${live === 1 ? "The person" : `The ${live} people`} on stage move on when they press "We're done"`, deskName: "" });
    const handoffLive = await liveHandoffAfter(studio, cur, next);
    const alex = handoffLive ? null : await alexAfter(cur, next);
    if (!handoffLive && !alex) {
      // A clip that ended early into a later intro is holding on the standby
      // loop (see /ended): the intro goes at its own time.
      const nr = next.runItemId && cur.autoNext && studio.fallbackVideoUrl && studio.stageMediaUrl === studio.fallbackVideoUrl ? await storage.getRunItem(next.runItemId) : undefined;
      if (nr?.kind === "Intro" && Date.parse(nr.startAtUtc) <= Date.now()) {
        const fresh = await storage.getStudioById(studio.id);
        if (fresh?.currentSceneId !== cur.id) return res.json({ action: "none" });
        const r = await applyScene(next.id, "auto");
        return res.status(r.status).json({ action: "take", why: "the next show's time", sceneId: next.id });
      }
      return res.json({ action: "none" });
    }
    const row = handoffLive?.row ?? alex!.row;
    const deskName = handoffLive?.deskName ?? "Alex";
    // A pre-recorded episode switches when its file ends; Alex's own hand-off clip has ended by the intro's time.
    if (cur.mediaUrl && studio.stageMediaPlaying && alex?.step !== "intro") return res.json({ action: "wait", why: "the episode switches to the thank-you slide when it ends", deskName, at: row.startAtUtc });
    const windowSeconds = Math.round((Date.parse(row.startAtUtc) - Date.now()) / 1000);
    const d = decideAdvance({ windowSeconds, stageSpeaking: req.body?.stageSpeaking === true, nextHostReady: false, heldSeconds: Math.max(0, -windowSeconds) });
    // The intro waits for its own time: no early start for the next show.
    // Alex's hours have nobody at the desk to wait for the speaker: they see a
    // 90-second clock, get 30 seconds' grace past time, and then she takes it.
    const go = alex?.step === "intro"
      ? windowSeconds <= 0 && d.action !== "hold" && d.action !== "escalate"
      : d.action === "take" || d.action === "take-early" || (alex?.step === "handoff" && windowSeconds <= -30);
    if (go) {
      const fresh = await storage.getStudioById(studio.id);
      if (fresh?.currentSceneId !== cur.id) return res.json({ action: "none" });
      const r = await applyScene(next.id, "auto");
      return res.status(r.status).json({ action: "take", why: d.why, deskName, sceneId: next.id });
    }
    res.json({ action: d.action, why: d.why, deskName, at: row.startAtUtc });
  });

  /**
   * A scene's clip finished on the producer's monitor. If the scene is set to
   * switch on by itself, take the next one. Safe to hear more than once — two
   * consoles open (Michael's and Andrew's) both report the end, and only the
   * first finds the scene still on air.
   */
  app.post("/api/admin/scenes/:id/ended", requireAdmin, async (req, res) => {
    const scene = await storage.getScene(Number(req.params.id));
    const studio = scene ? await storage.getStudioById(scene.studioId) : null;
    if (!scene || !studio) return res.status(404).json({ message: "Not found" });
    if (studio.currentSceneId !== scene.id) return res.json({ advanced: false });
    // A clip from Media ended, not the scene's own: back to the scene.
    const before = await readStageBefore(studio);
    if (before && before.url !== studio.stageMediaUrl) {
      await restoreStage(studio);
      return res.json({ advanced: false, restored: true });
    }
    // A LIVE stage studio (run of show v2, L9): a file part plays to its own end and then holds for the producer.
    // The auto-tick offers the next part; nothing moves by itself. Radio and the Marathon carry on below.
    if (await stageOfStudio(studio.id)) {
      await storage.setSetting(stageHeldKey(studio.id), String(scene.id));
      return res.json({ advanced: false, held: true });
    }
    const list = await storage.listScenes(studio.id);
    const next = list[list.findIndex((s) => s.id === scene.id) + 1];
    if (!next) return res.json({ advanced: false });
    // Manual: the clip ends and the stage waits for a press.
    if (transitionOf(studio, scene) === "manual") return res.json({ advanced: false, manual: true });
    // Alex's hand-off runs straight into the next intro when that show is close
    // (John at 7:30 after the 7:25 clip). Further off on the day, the standby
    // spot loops and the intro waits for its own time on the auto-tick, so
    // shows that run short never pull a live guest forward. An hour or more
    // away is a rehearsal: go.
    const alex = await alexAfter(scene, next);
    // Any clip set to move on that ends well before the next show's intro
    // (the Discovery promo after the 9:25 thank-you) waits the same way.
    const introRow = alex?.step === "intro" ? alex.row : scene.autoNext && next.runItemId ? await storage.getRunItem(next.runItemId) : undefined;
    const ahead = introRow?.kind === "Intro" ? Date.parse(introRow.startAtUtc) - Date.now() : 0;
    if (ahead > 3 * 60_000 && ahead < 60 * 60_000) {
      if (studio.fallbackVideoUrl) {
        const updated = await storage.updateStudio(studio.id, { stageMediaUrl: studio.fallbackVideoUrl, stageMediaKind: "video", stageMediaLabel: `${studio.fallbackLabel || "Standby"} (loop)`, stageMediaPlaying: true });
        if (updated) {
          const ev = await storage.getEventById(studio.eventId);
          await syncRoomMetadata(roomName(studio.id), studioMeta(ev?.name ?? "", updated, ev));
        }
      }
      return res.json({ advanced: false, waitingUntil: introRow!.startAtUtc });
    }
    // A pre-recorded show that ends into a hand-off with a co-host at the desk
    // goes to the thank-you slide by itself, switch or no switch.
    if (!scene.autoNext && !(await liveHandoffAfter(studio, scene, next)) && alex?.step !== "handoff") return res.json({ advanced: false });
    const r = await applyScene(next.id, "clip");
    res.status(r.status).json({ advanced: true, sceneId: next.id });
  });

  /** Crew in the green room bring a guest on or take them off, same rules as the console. */
  app.post("/api/host/studio/participants/:id/state", requireHostSession, async (req, res) => {
    const state = String(req.body?.state ?? "");
    if (!["Green room", "On stage"].includes(state)) return res.status(400).json({ message: "Unknown state" });
    const target = await storage.getStudioParticipantById(Number(req.params.id));
    const studio = target ? await storage.getStudioById(target.studioId) : null;
    if (!target || !studio) return res.status(404).json({ message: "Not found" });
    // A host or desk co-host may put themselves on (or take themselves off):
    // Amy adding herself to the hand-off slide. Anyone else is the crew's call.
    const self = (getSessionEmail(req) ?? "").trim().toLowerCase();
    const mine = Boolean(self) && target.email.trim().toLowerCase() === self && isShowHost(target, await showHosts());
    const crew = await isCrew(req, studio.eventId);
    if (!mine && !crew) return res.status(403).json({ message: "Only the crew can move people on stage." });
    // No script, no air (6 Oct AAR): a host or co-host putting themselves on
    // must have said they've read their script and the run of show.
    if (state === "On stage" && mine && !crew && !(await storage.getSetting(readyKey(studio.eventId, self)))) {
      return res.status(428).json({ message: "Read your script and the run of show first.", needsReady: true, eventId: studio.eventId });
    }
    if (state === "On stage") {
      const onStage = (await storage.listStudioParticipants(studio.id)).filter((p) => p.state === "On stage" && p.id !== target.id);
      if (onStage.length >= studio.maxOnStage) return res.status(409).json({ message: `The stage is full at ${studio.maxOnStage}. Take someone off first.` });
    }
    const row = await storage.setParticipantState(target.id, state);
    if (!row) return res.status(404).json({ message: "Not found" });
    await syncParticipantState(roomName(row.studioId), `p-${row.id}`, state, { displayTitle: row.displayTitle ?? "" });
    res.json(row);
  });

  /** Crew in the green room take scenes with the same call, checked against the crew list. */
  app.post("/api/host/scenes/:id/apply", requireHostSession, async (req, res) => {
    const scene = await storage.getScene(Number(req.params.id));
    const studio = scene ? await storage.getStudioById(scene.studioId) : null;
    if (!scene || !studio) return res.status(404).json({ message: "Not found" });
    if (!(await isCrew(req, studio.eventId))) return res.status(403).json({ message: "Only the crew can take scenes." });
    if (await scenesLocked(req)) return res.status(423).json({ message: "Scenes are run by the producer tonight. Message the team if you need a change." });
    const r = await applyScene(scene.id, "crew");
    res.status(r.status).json(r.body);
  });

  /** Stop a running countdown early — the clock comes off, the stage stays. */
  app.post("/api/admin/studio/countdown/clear", requireAdmin, async (req, res) => {
    const { studio } = await adminStudio(req);
    const updated = await storage.updateStudio(studio.id, { countdownEndsAtUtc: "", countdownLabel: "" });
    if (updated) {
      const ev = await storage.getEventById(studio.eventId);
      await syncRoomMetadata(roomName(studio.id), studioMeta(ev?.name ?? "", updated, ev));
    }
    res.json(updated);
  });

  /**
   * Take a run-of-show row: put whatever it carries on the stage, or clear the
   * stage if it carries nothing. This is what makes the rundown the scene list
   * — the producer follows it down and each row is one press.
   */
  /**
   * Take an agenda row = a scene: its media on the stage, and the right people
   * on it. A Segment with a booking brings that podcaster on (found by the
   * link they arrived through, or by name) and clears everyone else; the host
   * steps off unless the podcaster asked for an interviewer. Every other kind
   * of row is the host's — intro, handoff, sponsor read.
   */
  /**
   * A scene's named people come on stage with it ("Awards slide + the host"),
   * if they're in the room. With `clear`, everyone else goes back to the
   * green room first — except the producer's own console, which nobody moves.
   */
  async function bringScenePeople(studio: StudioRow, scene: SceneRow, clear: boolean) {
    const want = new Set(scene.stagePeople.split(",").map((e) => e.trim().toLowerCase()).filter(Boolean));
    if (!want.size && !clear) return;
    const present = (await storage.listStudioParticipants(studio.id)).filter(withPresence);
    let onStage = present.filter((p) => p.state === "On stage").length;
    for (const p of present) {
      const mine = want.has(p.email.trim().toLowerCase());
      let target = p.state as "On stage" | "Green room";
      if (mine) target = "On stage";
      else if (clear && !p.clientKey.startsWith("admin:")) target = "Green room";
      if (target === p.state) continue;
      if (target === "On stage" && onStage >= studio.maxOnStage) continue;
      onStage += target === "On stage" ? 1 : -1;
      await storage.setParticipantState(p.id, target);
      await syncParticipantState(roomName(studio.id), `p-${p.id}`, target);
    }
  }

  async function takeRunRow(studio: StudioRow, row: RunItemRow, opts: { keepPeople?: boolean; hostsAddThemselves?: boolean } = {}) {
    // Run of show v2: the first take of a part stamps when it went on air ("on air 9:37"). Only live-part rows, so the
    // Marathon and Radio never load ros2; loaded lazily because ros2 sits in the programme import cycle. Never blocks a take.
    if (/^live-part-\d+$/.test(row.sourceKey)) {
      try {
        await (await import("./live/ros2.js")).partTaken(row.sourceKey);
      } catch (err) {
        console.error("partTaken failed:", err);
      }
    }
    const signup = row.signupId ? await storage.getSignupById(row.signupId) : undefined;
    const norm = (v: string) => v.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
    const nameMatch = (a: string, b: string) => {
      const x = norm(a), y = norm(b);
      return x.length > 2 && y.length > 2 && (x.includes(y) || y.includes(x));
    };
    const hosts = await showHosts();
    const isHost = (p: StudioParticipantRow) => isHostAt(p, hosts, row.startAtUtc);
    // The booking's second host (Jane beside Riccoh at the opening) comes on with it.
    const coHostEmail = (signup?.coHostEmail ?? "").trim().toLowerCase();
    const belongs = (p: StudioParticipantRow) =>
      Boolean(signup) && (p.signupId === signup!.id || nameMatch(p.displayName, signup!.hostName) || nameMatch(p.displayName, signup!.podcastName) || (Boolean(coHostEmail) && p.email.trim().toLowerCase() === coHostEmail));
    const guestScene = row.kind === "Segment" && Boolean(signup);
    // A sponsor video or any clip plays full frame: the hosts step off (still
    // in the room, mics off the programme) and come back on the next scene.
    // Unless the scene keeps the people beside the clip.
    const mediaScene = !opts.keepPeople && Boolean(row.mediaUrl) && (row.mediaKind || "video") === "video";

    const moved: { id: number; to: string }[] = [];
    const present = (await storage.listStudioParticipants(studio.id)).filter(withPresence);
    let onStage = 0;
    let keptHosts = 0;
    // Hosts who stay come first, so a full stage turns away a newcomer, never them.
    const order = [...present].sort((a, b) => Number(b.state === "On stage" && isShowHost(b, hosts)) - Number(a.state === "On stage" && isShowHost(a, hosts)));
    for (const p of order) {
      let target: "On stage" | "Green room";
      // A host or co-host already on stage stays there whatever is taken:
      // they take themselves off. Moving on mustn't cut them mid-sentence.
      if (p.state === "On stage" && isShowHost(p, hosts)) { target = "On stage"; keptHosts += 1; }
      else if (mediaScene) target = "Green room";
      // A co-host who is also a podcaster is the guest on their own show.
      else if (guestScene && belongs(p)) target = "On stage";
      // The admin's own console (the producer) never gets pulled on by a scene:
      // on 5 Oct Andrew kept landing on air at every intro. They add themselves.
      else if (p.clientKey.startsWith("admin:")) target = "Green room";
      // On a hand-off slide the hosts add themselves when they're ready.
      else if (isHost(p)) target = opts.hostsAddThemselves || (guestScene && !signup!.needsInterviewer) ? "Green room" : "On stage";
      // A podcaster's guest comes on with them: anyone who joined through the
      // same signup link.
      else target = guestScene && belongs(p) ? "On stage" : "Green room";
      const kept = p.state === "On stage" && isShowHost(p, hosts);
      if (target === "On stage") {
        if (onStage >= studio.maxOnStage && !kept) target = "Green room";
        else onStage += 1;
      }
      if (p.state !== target) {
        await storage.setParticipantState(p.id, target);
        await syncParticipantState(roomName(studio.id), `p-${p.id}`, target);
        moved.push({ id: p.id, to: target });
      }
    }

    const updated = await storage.updateStudio(studio.id, {
      currentRunItemId: row.id,
      stageMediaUrl: row.mediaUrl,
      stageMediaKind: row.mediaKind || "video",
      stageMediaLabel: row.mediaLabel || row.title,
      stageMediaPlaying: Boolean(row.mediaUrl),
    });
    if (updated) {
      const ev = await storage.getEventById(studio.eventId);
      await syncRoomMetadata(roomName(studio.id), studioMeta(ev?.name ?? "", updated, ev));
    }
    // The ceremonies are the host's own (Riccoh runs them from the studio, not
    // the green room), so nobody is "missing" when he isn't waiting there.
    const team = signup ? await storage.listEventTeam(studio.eventId).catch(() => []) : [];
    const sgEmail = (signup?.email ?? "").trim().toLowerCase();
    const hostsOwn = Boolean(signup) && (/ceremon/i.test(signup!.podcastName) || isHouse(sgEmail) || hosts.emails.has(sgEmail) || team.some((m) => m.email.trim().toLowerCase() === sgEmail));
    const missing = guestScene && !hostsOwn && !present.some((p) => belongs(p));
    return { studio: updated, moved, missing: missing ? signup!.podcastName : null, keptHosts };
  }

  // The rows come from the studio's own event (adminStudio already falls back to the body's event, then the
  // featured one, exactly as before), so a stage studio's console takes its own rows.
  app.post("/api/admin/run-of-show/:id/take", requireAdmin, async (req, res) => {
    const { studio } = await adminStudio(req);
    const items = await storage.listRunOfShow(Number(req.body?.eventId) || studio.eventId);
    const row = items.find((r) => r.id === Number(req.params.id));
    if (!row) {
      res.status(404).json({ message: "Not found" });
      return;
    }
    res.json(await takeRunRow(studio, row));
  });

  /** The row after the one on now (or the first). What "next scene" presses. */
  app.post("/api/admin/run-of-show/next", requireAdmin, async (req, res) => {
    const { studio } = await adminStudio(req);
    const items = await storage.listRunOfShow(Number(req.body?.eventId) || studio.eventId);
    const idx = items.findIndex((r) => r.id === studio.currentRunItemId);
    const row = items[idx + 1];
    if (!row) {
      res.status(409).json({ message: idx === -1 ? "Nothing in the agenda yet." : "That was the last row." });
      return;
    }
    res.json(await takeRunRow(studio, row));
  });

  /** Put something on the stage, or take it off. */
  app.post("/api/admin/media/order", requireAdmin, async (req, res) => {
    const ids = (Array.isArray(req.body?.ids) ? req.body.ids : []).map(Number).filter((n: number) => Number.isInteger(n) && n > 0).slice(0, 1000);
    await storage.setAssetOrder(ids);
    res.json({ ok: true });
  });

  app.delete("/api/admin/media/:id", requireAdmin, async (req, res) => {
    const ok = await storage.deleteAsset(Number(req.params.id));
    if (!ok) return res.status(404).json({ message: "That file is already gone." });
    res.json({ ok: true });
  });

  /**
   * A clip played from Media over a scene is an interruption, not a new scene.
   * What the scene had on the stage is kept aside when the clip goes up, and
   * put back when the clip ends or someone presses Back to the stage, instead
   * of leaving the empty holding card. Kept in settings, not a studios column.
   */
  type StageBefore = { sceneId: number; takenAt: string; url: string; kind: string; label: string; playing: boolean };
  const beforeKey = (studioId: number) => `stage_before:${studioId}`;
  async function readStageBefore(studio: StudioRow): Promise<StageBefore | null> {
    try {
      const b = JSON.parse((await storage.getSetting(beforeKey(studio.id))) || "null") as StageBefore | null;
      // Only for the scene it was taken from: a scene taken since owns the stage.
      return b && b.sceneId === studio.currentSceneId && b.takenAt === (studio.currentSceneTakenAtUtc ?? "") ? b : null;
    } catch {
      return null;
    }
  }
  /** What the scene on air puts on the stage by itself: its own file or slide, else the cameras. */
  async function sceneStage(studio: StudioRow): Promise<{ stageMediaUrl?: string; stageMediaKind?: string; stageMediaLabel?: string; stageMediaPlaying: boolean } | null> {
    const scene = studio.currentSceneId ? await storage.getScene(studio.currentSceneId) : undefined;
    if (!scene) return null;
    const u = scene.mediaUrl.trim();
    if (scene.kind !== "media" || !u) return { stageMediaPlaying: false };
    return { stageMediaUrl: u.startsWith("/") && !u.startsWith("//") ? `${PUBLIC_ORIGIN}${u}` : u, stageMediaKind: scene.mediaKind, stageMediaLabel: scene.mediaLabel, stageMediaPlaying: true };
  }
  async function restoreStage(studio: StudioRow): Promise<StudioRow | undefined> {
    const b = await readStageBefore(studio);
    await storage.setSetting(beforeKey(studio.id), "");
    // The scene itself first (so a stage already left empty comes back too), then what was kept aside.
    const patch = (await sceneStage(studio)) ?? (b ? { stageMediaUrl: b.url, stageMediaKind: b.kind, stageMediaLabel: b.label, stageMediaPlaying: b.playing } : { stageMediaPlaying: false });
    const updated = await storage.updateStudio(studio.id, patch);
    if (updated) {
      const ev = await storage.getEventById(studio.eventId);
      await syncRoomMetadata(roomName(studio.id), studioMeta(ev?.name ?? "", updated, ev));
    }
    return updated;
  }

  app.post("/api/admin/studio/media", requireAdmin, async (req, res) => {
    const { studio } = await adminStudio(req);
    const action = String(req.body?.action ?? "");
    if (action === "stop") return res.json(await restoreStage(studio));
    // Going up over a scene: keep what the scene had, unless a clip is already
    // covering it (switching clips keeps the scene's, not the last clip's).
    if (studio.currentSceneId && !(await readStageBefore(studio))) {
      await storage.setSetting(beforeKey(studio.id), JSON.stringify({
        sceneId: studio.currentSceneId, takenAt: studio.currentSceneTakenAtUtc ?? "",
        url: studio.stageMediaUrl, kind: studio.stageMediaKind, label: studio.stageMediaLabel, playing: studio.stageMediaPlaying,
      } satisfies StageBefore));
    }
    const patch =
      action === "stop"
        ? { stageMediaPlaying: false }
        : {
            // The library's own files come as paths (/api/studio/media/12);
            // the recorder and the watch page load them from elsewhere, so
            // they need the whole address.
            stageMediaUrl: (() => {
              const u = String(req.body?.url ?? "").trim().slice(0, 600);
              return u.startsWith("/") && !u.startsWith("//") ? `https://${req.get("host")}${u}` : u;
            })(),
            stageMediaKind: req.body?.kind === "image" ? "image" : "video",
            stageMediaLabel: String(req.body?.label ?? "").trim().slice(0, 120),
            stageMediaPlaying: true,
            // A clip played over a scene isn't that show: no name bar from it.
            bannerVisible: false,
          };
    if (action !== "stop" && !/^https?:\/\//i.test(String(patch.stageMediaUrl ?? ""))) {
      res.status(400).json({ message: "That needs a full https:// link." });
      return;
    }
    const updated = await storage.updateStudio(studio.id, patch);
    if (updated) {
      const ev = await storage.getEventById(studio.eventId);
      await syncRoomMetadata(roomName(studio.id), studioMeta(ev?.name ?? "", updated, ev));
    }
    res.json(updated);
  });

  /**
   * A podcaster's own channel carries the show only from its time: the whole
   * day from 15 minutes before the first show, their segment from 15 minutes
   * before their slot to its end. Before that, going live (a rehearsal, a
   * test, the studio started early) reaches our watch page and our own house
   * destinations only, never their audience. House rows have no owner.
   */
  const CHANNEL_EARLY_MS = 15 * 60_000;
  /** A stream-key channel's id in the producer's list: this plus the booking id (accounts' ids are far below it). */
  const KEY_CHANNEL = 10_000_000;
  /**
   * A destination that runs only between two times: a LinkedIn Live event
   * lasts four hours at most, so the day goes out as four of them, each its
   * own key. Kept in settings (dest_window:<id>), not a destinations column.
   */
  async function destWindow(id: number): Promise<{ start: number; end: number } | null> {
    try {
      const w = JSON.parse((await storage.getSetting(`dest_window:${id}`)) || "null") as { start: string; end: string } | null;
      return w ? { start: Date.parse(w.start), end: Date.parse(w.end) } : null;
    } catch {
      return null;
    }
  }
  /** LinkedIn's four-hour blocks from the event's start; ours starts feeding 5 minutes early so their preview has a picture. */
  function linkedinBlock(ev: { startAtUtc: string }, i: number): { start: string; end: string } {
    const t0 = Date.parse(ev.startAtUtc) + i * 4 * 3600_000;
    return { start: new Date(t0 - 5 * 60_000).toISOString(), end: new Date(t0 + 4 * 3600_000).toISOString() };
  }
  async function channelWindow(d: DestinationRow): Promise<{ open: boolean; opensAt: string }> {
    const timed = await destWindow(d.id);
    if (timed) { const now = Date.now(); return { open: now >= timed.start && now < timed.end, opensAt: new Date(timed.start).toISOString() }; }
    if (!d.ownerEmail) return { open: true, opensAt: "" };
    const ev = await storage.getEventById(d.eventId);
    if (!ev) return { open: false, opensAt: "" };
    const start = Date.parse(ev.startAtUtc);
    let from = start - CHANNEL_EARLY_MS;
    let to = start + ev.durationHours * 3600_000;
    if (d.signupId) {
      const sg = await storage.getSignupById(d.signupId);
      if (!sg) return { open: false, opensAt: "" };
      const slot = start + sg.slotIndex * ev.slotMinutes * 60_000;
      from = slot - CHANNEL_EARLY_MS;
      to = slot + ev.slotMinutes * 60_000;
    }
    const now = Date.now();
    return { open: now >= from && now <= to, opensAt: new Date(from).toISOString() };
  }
  const etLabel = (iso: string) => new Intl.DateTimeFormat("en-US", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/New_York" }).format(new Date(iso)) + " ET";

  /**
   * A fresh broadcast without going off air. LiveKit ends a stream at 12 hours
   * (the marathon runs 16), so each destination moves to a new egress one at a
   * time: off the old, onto the new, a second or two each. The new one also
   * loads the stage page fresh. The old one stops last.
   */
  app.post("/api/admin/studio/broadcast/renew", requireAdmin, async (req, res) => {
    const { studio } = await adminStudio(req);
    const old = studio.broadcastEgressId;
    if (!old) return res.status(409).json({ message: "Not broadcasting." });
    const live = (await storage.listDestinations(studio.eventId)).filter((d) => d.live);
    if (!live.length) return res.status(409).json({ message: "No destinations are live." });
    const [first, ...rest] = live;
    await updateBroadcastTargets(old, [], [ingestUrl(first)]).catch(() => {});
    const neu = await startBroadcast(roomName(studio.id), [{ url: ingestUrl(first), label: first.label || first.platform }], `${PUBLIC_ORIGIN}/studio/composite`);
    await storage.updateStudio(studio.id, { broadcastEgressId: neu });
    // Outputs can only be changed once it's pushing.
    for (let i = 0; i < 40 && !(await egressIsActive(neu).catch(() => false)); i++) await new Promise((r) => setTimeout(r, 1000));
    const moved: string[] = [first.label || first.platform];
    const failed: string[] = [];
    for (const d of rest) {
      try {
        await updateBroadcastTargets(old, [], [ingestUrl(d)]).catch(() => {});
        await updateBroadcastTargets(neu, [ingestUrl(d)], []);
        moved.push(d.label || d.platform);
      } catch (err) {
        failed.push(`${d.label || d.platform}: ${(err as Error).message}`);
      }
    }
    if (!failed.length) await stopEgressById(old).catch((err) => console.warn("Old broadcast already stopped:", (err as Error).message));
    res.json({ old, egressId: neu, moved, failed });
  });

  app.post("/api/admin/studio/broadcast", requireAdmin, async (req, res) => {
    if (!isLiveKitConfigured()) {
      res.status(503).json({ message: "No media layer configured for this event." });
      return;
    }
    const { eventId, studio } = await adminStudio(req);
    const action = String(req.body?.action ?? "");

    if (action === "stop") {
      if (studio.broadcastEgressId) await stopEgressById(studio.broadcastEgressId);
      for (const d of await storage.listDestinations(eventId)) {
        if (d.live) await storage.updateDestination(d.id, { live: false });
      }
      // Whatever was on the stage stops with the broadcast.
      //
      // A countdown counts against the viewer's own clock from a timestamp in
      // the room metadata, so ending the stream left it running — the show was
      // over and the watch page was still ticking towards a break that was
      // never coming. Same for a clip playing out. The scene itself is kept,
      // so the rail is where the producer left it when they come back.
      const off = await storage.updateStudio(studio.id, {
        broadcastEgressId: "",
        status: "Offline",
        countdownEndsAtUtc: "",
        countdownLabel: "",
        stageMediaPlaying: false,
      });
      const ev0 = await storage.getEventById(eventId);
      if (off) await syncRoomMetadata(roomName(studio.id), studioMeta(ev0?.name ?? "", off, ev0));
      res.json(off);
      return;
    }
    if (action !== "start") {
      res.status(400).json({ message: "Unknown action" });
      return;
    }
    if (studio.broadcastEgressId) {
      res.status(409).json({ message: "Already going out. Stop it first." });
      return;
    }
    // Our own watch page is always a destination — viewers subscribe to the
    // room directly, no egress involved. An egress is only needed to push to
    // somebody else's RTMP, so with no external destinations we simply go Live
    // and the audience watches on our site.
    // Podcasters' whole-show channels join only once the day has begun (the cron adds them then).
    const rows: DestinationRow[] = [];
    for (const d of (await storage.listDestinations(eventId)).filter((x) => x.enabled && !x.signupId)) {
      if ((await channelWindow(d)).open) rows.push(d);
    }
    let egressId = "";
    if (rows.length > 0) {
      egressId = await startBroadcast(
        roomName(studio.id),
        rows.map((d) => ({ url: ingestUrl(d), label: d.label || d.platform })),
        templateBaseUrl(req),
      );
      for (const d of rows) await storage.updateDestination(d.id, { live: true });
    }
    const updated = await storage.updateStudio(studio.id, { broadcastEgressId: egressId, status: "Live" });
    const ev = await storage.getEventById(eventId);
    if (updated) await syncRoomMetadata(roomName(studio.id), studioMeta(ev?.name ?? "", updated, ev));
    res.json(updated);
  });

  /**
   * Every minute: when the day begins and the studio is already on air, the
   * podcasters' whole-show channels join the broadcast (going live earlier
   * left them out on purpose).
   */
  // The Radio off switch refuses every /api/booth route while it's off, so it goes before all of them.
  registerRadioGate(app);
  // MilitaryVoices Radio's days start, renew and stop on their own.
  registerDxBroadcast(app, PUBLIC_ORIGIN, requireAdmin);

  app.get("/api/cron/studio-channels", async (req, res) => {
    const secret = process.env.CRON_SECRET;
    if (secret && (req.headers.authorization ?? "").replace(/^Bearer\s+/i, "") !== secret) return res.status(401).json({ message: "Not authorised." });
    // Every minute: Vercel's scheduler is running.
    void beat("cron");
    // Track R (R-C): with events:explicit:cron on, every MV event's own studio (Radio's days excepted: its dx:events
    // cron runs them), never the featured singleton. Off: exactly as below.
    if (await explicitOn("cron")) {
      const studios: unknown[] = [];
      for (const s of await mvEventStudios({ radio: false, liveOnly: false })) {
        studios.push({ eventId: s.event.id, studioId: s.studio.id, ...(await studioChannels(s.event, s.studio).catch((err) => ({ error: (err as Error).message }))) });
      }
      return res.json({ explicit: true, studios });
    }
    // The featured studio exactly as before, then each LIVE stage's own studio (Packet B): each one only ever
    // touches its own event's line-up and destinations.
    const featured = (await studioForStage())!;
    const out = await studioChannels(featured.event, featured.studio);
    const stagesOut: unknown[] = [];
    // Destinations belong to an event, so one studio per event: a stage in the featured event (or a second stage in
    // an event already done) would push the same channels twice.
    const done = new Set([featured.event.id]);
    for (const s of await stageStudios().catch(() => [])) {
      if (done.has(s.event.id)) continue;
      done.add(s.event.id);
      stagesOut.push({ stageId: s.stageId, studioId: s.studio.id, ...(await studioChannels(s.event, s.studio).catch((err) => ({ error: (err as Error).message }))) });
    }
    res.json(stagesOut.length ? { ...out, stages: stagesOut } : out);
  });

  async function studioChannels(ev: Awaited<ReturnType<typeof storage.getFeaturedEvent>>, studio: StudioRow): Promise<Record<string, unknown>> {
    if (!studio.broadcastEgressId && studio.status !== "Live") return { added: 0, reason: "not on air" };
    const segments = await segmentChannels(ev, studio).catch((err) => { console.error("Segment channels failed:", err); return { on: [], off: [] as string[] }; });
    const timed = await timedDestinations(studio).catch((err) => { console.error("Timed destinations failed:", err); return { on: [] as string[], off: [] as string[] }; });
    const fresh = (await storage.getStudioById(studio.id)) ?? studio;
    studio.broadcastEgressId = fresh.broadcastEgressId;
    const due: DestinationRow[] = [];
    for (const d of await storage.listDestinations(ev.id)) {
      if (d.ownerEmail && !d.signupId && d.enabled && !d.live && (await channelWindow(d)).open) due.push(d);
    }
    if (due.length && !studio.broadcastEgressId) {
      const egressId = await startBroadcast(roomName(studio.id), due.map((d) => ({ url: ingestUrl(d), label: d.label || d.platform })), `${PUBLIC_ORIGIN}/studio/composite`);
      await storage.updateStudio(studio.id, { broadcastEgressId: egressId });
      for (const d of due) await storage.updateDestination(d.id, { live: true });
    } else if (due.length) {
      await updateBroadcastTargets(studio.broadcastEgressId, due.map((d) => ingestUrl(d)), []);
      for (const d of due) await storage.updateDestination(d.id, { live: true });
    }
    return { added: due.length, segments, timed };
  }

  /**
   * A podcaster's own channel carries their segment and nothing else: on a
   * minute before their slot, off when the slot ends. The YouTube broadcast is
   * opened on their channel the first time (auto-start, auto-stop), kept as a
   * destination row tied to their booking, and added to or dropped from the
   * running broadcast by the minute cron. Switched off under Streaming to: never.
   */
  /** Timed destinations (the LinkedIn blocks): on inside their window, off outside it. */
  async function timedDestinations(studio: StudioRow): Promise<{ on: string[]; off: string[] }> {
    const on: string[] = [], off: string[] = [];
    let egressId = (await storage.getStudioById(studio.id))?.broadcastEgressId ?? studio.broadcastEgressId;
    const now = Date.now();
    for (const d of await storage.listDestinations(studio.eventId)) {
      const w = await destWindow(d.id);
      if (!w) continue;
      const want = d.enabled && now >= w.start && now < w.end;
      try {
        if (want && !d.live) {
          if (!egressId) {
            egressId = await startBroadcast(roomName(studio.id), [{ url: ingestUrl(d), label: d.label || d.platform }], `${PUBLIC_ORIGIN}/studio/composite`);
            await storage.updateStudio(studio.id, { broadcastEgressId: egressId });
          } else {
            await updateBroadcastTargets(egressId, [ingestUrl(d)], []);
          }
          await storage.updateDestination(d.id, { live: true });
          on.push(d.label || d.platform);
        } else if (!want && d.live) {
          if (egressId) await updateBroadcastTargets(egressId, [], [ingestUrl(d)]);
          await storage.updateDestination(d.id, { live: false });
          off.push(d.label || d.platform);
        }
      } catch (err) {
        void slackNote(`:warning: Couldn't ${want ? "start" : "stop"} ${d.label || d.platform}: ${(err as Error).message}`);
      }
    }
    if (on.length) void slackNote(`:large_blue_circle: Now streaming to ${on.join(", ")}.${on.some((n) => /linkedin/i.test(n)) ? " Press Go live in LinkedIn within 10 minutes." : ""}`);
    return { on, off };
  }

  const SEGMENT_LEAD_MS = 60_000;
  /** Once per show, not once a minute. */
  const segmentWarned = new Set<number>();
  /** Right after a scene is taken: switch channels now rather than at the next minute. Never throws. */
  async function kickSegments(studioId: number): Promise<void> {
    try {
      const st = await storage.getStudioById(studioId);
      if (!st || (!st.broadcastEgressId && st.status !== "Live")) return;
      // The featured event's studios as before, or a LIVE stage's studio with its own event (Packet B).
      const ev = await eventForStudio(st);
      if (!ev) return;
      await segmentChannels(ev, st);
    } catch (err) {
      console.error("Segment channels after a scene failed:", err);
    }
  }
  async function segmentChannels(ev: Awaited<ReturnType<typeof storage.getFeaturedEvent>>, studio: StudioRow): Promise<{ on: string[]; off: string[] }> {
    const on: string[] = [], off: string[] = [];
    const now = Date.now();
    const start = Date.parse(ev.startAtUtc);
    const signups = (await storage.listSignups(ev.id)).filter((x) => x.status !== "cancelled");
    // The scene on air decides: a podcaster's intro or segment puts their
    // channel on, anything else (the hand-off, a sponsor, the desk) takes it
    // off. Only a scene made by hand, with no row behind it, falls back to the clock.
    const scene = studio.currentSceneId ? await storage.getScene(studio.currentSceneId) : undefined;
    const row = scene?.runItemId ? await storage.getRunItem(scene.runItemId) : undefined;
    const onAirSignup: number | null | undefined = row ? row.signupId ?? null : undefined;
    const dests = await storage.listDestinations(ev.id);
    let egressId = studio.broadcastEgressId;
    // Who goes out on their own YouTube: everyone in the line-up with a saved stream key (22 Nov), and, until they
    // save one, those connected the old way (Google sign-in, their segment only).
    const accounts = new Map((await storage.listYoutubeAccounts()).map((a) => [a.email.trim().toLowerCase(), a]));
    const people: { email: string; sg: (typeof signups)[number]; key: string; a?: Awaited<ReturnType<typeof storage.listYoutubeAccounts>>[number] }[] = [];
    for (const sg of signups) {
      const email = sg.email.trim().toLowerCase();
      if (!email || people.some((p) => p.email === email)) continue;
      const key = await getYoutubeKey(email).catch(() => "");
      const a = accounts.get(email);
      if (key || (YOUTUBE_OAUTH && a && a.scope === "segment" && a.channelId)) people.push({ email, sg, key, a });
    }
    for (const { email, sg, key, a } of people) {
      const enabled = key ? (await storage.getSetting(`yt-key-off:${email}`).catch(() => null)) !== "1" : a?.enabled !== false;
      const slot = start + sg.slotIndex * ev.slotMinutes * 60_000;
      // Never before 15 minutes ahead of their slot, however early their scene comes up.
      const opened = now >= slot - CHANNEL_EARLY_MS;
      const byClock = now >= slot - SEGMENT_LEAD_MS && now < slot + ev.slotMinutes * 60_000;
      const theirs = onAirSignup === undefined ? byClock : onAirSignup === sg.id;
      const want = opened && theirs && enabled;
      let d = dests.find((x) => x.signupId === sg.id && x.platform === "youtube");
      try {
        if (key) {
          // A stream key: nothing to open on YouTube (their channel's Auto-start begins the broadcast when we push,
          // Auto-stop ends it when we stop). From 15 minutes ahead the destination exists; their scene adds the pipe.
          if (d && !d.live && (d.rtmpUrl !== YOUTUBE_RTMP || d.streamKey !== key)) { await storage.deleteDestination(d.id); d = undefined; }
          if (!d && opened && enabled && now < slot + ev.slotMinutes * 60_000) {
            d = await storage.createDestination(ev.id, sg.email, { platform: "youtube", label: `${sg.podcastName} · YouTube`, rtmpUrl: YOUTUBE_RTMP, streamKey: key, enabled: true, signupId: sg.id });
          }
        }
        // A broadcast opened for an earlier test has ended on YouTube (auto-stop);
        // its key won't go live again, so their real slot gets a fresh one.
        if (!key && opened && d && !d.live && Date.parse(d.createdAt) < slot - 30 * 60_000) {
          await storage.deleteDestination(d.id);
          d = undefined;
        }
        // Opened on YouTube ahead (from 15 minutes before), so taking their
        // scene only has to add a pipe, not wait on three YouTube calls.
        if (!key && !d && opened && enabled && now < slot + ev.slotMinutes * 60_000) {
          const token = await youtubeToken(email);
          if (!token) {
            if (want && !segmentWarned.has(sg.id)) { segmentWarned.add(sg.id); void slackNote(`:warning: ${sg.podcastName.trim() || sg.hostName} is on now but their YouTube won't sign in, so their segment is on our watch page only.`); }
            continue;
          }
          const b = await createBroadcast(token, { title: sg.podcastName || sg.hostName, description: `Live from ${ev.name} on MilitaryVoices.io.`, startAtIso: new Date(Math.max(now, slot)).toISOString() });
          d = await storage.createDestination(ev.id, sg.email, { platform: "youtube", label: `${sg.podcastName} · YouTube`, rtmpUrl: b.ingestAddress, streamKey: b.streamName, enabled: true, signupId: sg.id });
        }
        if (want && d && !d.live) {
          if (!egressId) {
            egressId = await startBroadcast(roomName(studio.id), [{ url: ingestUrl(d), label: d.label }], `${PUBLIC_ORIGIN}/studio/composite`);
            await storage.updateStudio(studio.id, { broadcastEgressId: egressId });
          } else {
            await updateBroadcastTargets(egressId, [ingestUrl(d)], []);
          }
          await storage.updateDestination(d.id, { live: true });
          on.push(sg.podcastName || sg.hostName);
        } else if (!want && d?.live) {
          if (egressId) await updateBroadcastTargets(egressId, [], [ingestUrl(d)]);
          await storage.updateDestination(d.id, { live: false });
          off.push(sg.podcastName || sg.hostName);
        }
      } catch (err) {
        console.error(`Segment channel for ${email} failed:`, err);
        void slackNote(`:warning: Couldn't ${want ? "start" : "stop"} ${sg.podcastName.trim() || sg.hostName}'s YouTube for their segment: ${(err as Error).message}`);
      }
    }
    return { on, off };
  }

  /** Add or drop one destination while the broadcast is already running. */
  app.patch("/api/admin/studio/broadcast", requireAdmin, async (req, res) => {
    const { studio } = await adminStudio(req);
    if (!studio.broadcastEgressId) {
      res.status(409).json({ message: "Nothing is going out yet." });
      return;
    }
    const clean = (v: unknown) =>
      (Array.isArray(v) ? v : []).map((u) => String(u).trim()).filter((u) => /^rtmps?:\/\//i.test(u));
    await updateBroadcastTargets(studio.broadcastEgressId, clean(req.body?.add), clean(req.body?.remove));
    res.json({ ok: true });
  });

  // ---- Destinations -------------------------------------------------------------
  //      A destination with no signupId is the house's own and carries the whole
  //      event. One tied to a signup belongs to that podcaster and is attached
  //      to the running broadcast for their slot only — which is how the event
  //      borrows each speaker's audience and then hands it back.
  /**
   * Where LiveKit's recorder should load the broadcast layout from. Egress runs
   * on LiveKit's machines, so this has to be publicly reachable — on localhost
   * we return nothing and fall back to LiveKit's stock grid.
   */
  function templateBaseUrl(req: Request): string | undefined {
    const host = req.get("host") ?? "";
    if (!host || /^(localhost|127\.0\.0\.1|\[::1\])(:|$)/i.test(host)) return undefined;
    return `${req.protocol}://${host}/studio/composite`;
  }

  /** Everything the broadcast layout needs, in one shape. */
  function studioMeta(
    eventName: string,
    st: StudioRow,
    ev?: { startAtUtc: string; durationHours: number } | null,
  ) {
    const startMs = ev?.startAtUtc ? Date.parse(ev.startAtUtc) : NaN;
    return {
      eventName,
      // The stage and its graphics come from one place, shared with the
      // console's own monitor — see shared/stageMeta.ts for why.
      ...stageMetaFromStudio(st),
      // The event's own window travels with the metadata so the page can be
      // honest about the clock without another request: which standby to play,
      // and whether "Live" is even possible yet.
      eventStartAtUtc: ev?.startAtUtc ?? "",
      eventEndAtUtc: Number.isFinite(startMs)
        ? new Date(startMs + (ev?.durationHours ?? 24) * 3600000).toISOString()
        : "",
    };
  }

  function ingestUrl(d: { rtmpUrl: string; streamKey: string }): string {
    return `${d.rtmpUrl.replace(/\/+$/, "")}/${d.streamKey}`;
  }

  /** Stream keys are credentials: a browser only ever sees the last four. */
  function publicDestination(d: DestinationRow) {
    return {
      id: d.id,
      signupId: d.signupId,
      platform: d.platform,
      label: d.label,
      rtmpUrl: d.rtmpUrl,
      keyHint: d.streamKey ? `••••${d.streamKey.slice(-4)}` : "",
      enabled: d.enabled,
      live: d.live,
      ownerEmail: d.ownerEmail,
    };
  }

  /**
   * Everywhere the stream can go: the house destinations, and every
   * podcaster's connected YouTube channel that streams their own segment.
   * The channels are not destination rows (their broadcast is opened when
   * their slot comes up), so they are listed here with a switch of their own.
   */
  app.get("/api/admin/destinations", requireAdmin, async (req, res) => {
    noStore(res);
    const eventId = Number(req.query.eventId) || (await storage.getFeaturedEvent()).id;
    const ev = await storage.getEventById(eventId);
    const house = await Promise.all((await storage.listDestinations(eventId)).map(async (d) => {
      // A podcaster's whole-show channel says when it opens, so "on but not live" reads right.
      const timed = await destWindow(d.id);
      if (timed) {
        const t = (ms: number) => new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", timeZone: "America/New_York" }).format(new Date(ms));
        return { ...publicDestination(d), kind: "house" as const, opensLabel: `Runs ${t(timed.start)}–${t(timed.end)} ET, by itself` };
      }
      const w = d.ownerEmail ? await channelWindow(d) : null;
      return { ...publicDestination(d), kind: "house" as const, ...(w && !w.open && w.opensAt ? { opensLabel: `Opens ${etLabel(w.opensAt)}` } : {}) };
    }));
    const signups = (await storage.listSignups(eventId)).filter((s) => s.status !== "cancelled");
    const at = (slot: number) => ev ? new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", timeZone: "America/New_York" }).format(new Date(Date.parse(ev.startAtUtc) + slot * ev.slotMinutes * 60_000)) + " ET" : "";
    const channels: PublicDestination[] = [];
    // A saved stream key first (22 Nov); their id is KEY_CHANNEL + the booking, so the switch below can tell them apart.
    const keyed = new Set<string>();
    for (const sg of signups) {
      const email = sg.email.trim().toLowerCase();
      if (!email || keyed.has(email) || !(await getYoutubeKey(email).catch(() => ""))) continue;
      keyed.add(email);
      channels.push({
        id: -(KEY_CHANNEL + sg.id), signupId: sg.id, kind: "channel", platform: "youtube",
        label: `${sg.podcastName || email} · their YouTube (stream key) · their segment`, rtmpUrl: "", keyHint: "",
        enabled: (await storage.getSetting(`yt-key-off:${email}`).catch(() => null)) !== "1", live: false, ownerEmail: sg.email,
        hostName: sg.hostName, podcastName: sg.podcastName, slotLabel: at(sg.slotIndex),
        ...(ev ? { opensLabel: `Opens ${etLabel(new Date(Date.parse(ev.startAtUtc) + sg.slotIndex * ev.slotMinutes * 60_000 - 15 * 60_000).toISOString())}` } : {}),
      });
    }
    for (const a of YOUTUBE_OAUTH ? await storage.listYoutubeAccounts() : []) {
      if (a.scope !== "segment" || !a.channelId || keyed.has(a.email.trim().toLowerCase())) continue;
      const sg = signups.find((s) => s.email.trim().toLowerCase() === a.email.trim().toLowerCase());
      if (!sg) continue;
      channels.push({
        id: -a.id, signupId: sg.id, kind: "channel", platform: "youtube",
        label: `${a.channelTitle || a.email} · their segment`, rtmpUrl: "", keyHint: "",
        enabled: a.enabled !== false, live: false, ownerEmail: a.email,
        hostName: sg.hostName, podcastName: sg.podcastName, slotLabel: at(sg.slotIndex),
        ...(ev ? { opensLabel: `Opens ${etLabel(new Date(Date.parse(ev.startAtUtc) + sg.slotIndex * ev.slotMinutes * 60_000 - 15 * 60_000).toISOString())}` } : {}),
      });
    }
    channels.sort((x, y) => (signups.find((s) => s.id === x.signupId)?.slotIndex ?? 0) - (signups.find((s) => s.id === y.signupId)?.slotIndex ?? 0));
    res.json([...house, ...channels]);
  });
  /** A podcaster's channel switched off: their segment stays on our watch page only. */
  app.patch("/api/admin/youtube-accounts/:id", requireAdmin, async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ message: "Which channel?" });
    if (id > KEY_CHANNEL) {
      const sg = await storage.getSignupById(id - KEY_CHANNEL);
      if (!sg) return res.status(404).json({ message: "No such booking." });
      await storage.setSetting(`yt-key-off:${sg.email.trim().toLowerCase()}`, req.body?.enabled === false ? "1" : "");
      return res.json({ ok: true });
    }
    await storage.setYoutubeAccountEnabled(id, req.body?.enabled !== false);
    res.json({ ok: true });
  });

  app.post("/api/admin/destinations", requireAdmin, async (req, res) => {
    const parsed = destinationInputSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ message: fromError(parsed.error).toString() });
      return;
    }
    const eventId = Number(req.body?.eventId) || (await storage.getFeaturedEvent()).id;
    const created = await storage.createDestination(eventId, "", parsed.data);
    const block = Number(req.body?.linkedinBlock);
    if (Number.isInteger(block) && block >= 0 && block < 6) {
      const ev = await storage.getEventById(eventId);
      if (ev) await storage.setSetting(`dest_window:${created.id}`, JSON.stringify(linkedinBlock(ev, block)));
    }
    res.status(201).json(publicDestination(created));
  });

  app.patch("/api/admin/destinations/:id", requireAdmin, async (req, res) => {
    const existing = await storage.getDestination(Number(req.params.id));
    if (!existing) {
      res.status(404).json({ message: "Not found" });
      return;
    }
    const patch: Record<string, unknown> = {};
    if (typeof req.body?.enabled === "boolean") patch.enabled = req.body.enabled;
    if (typeof req.body?.label === "string") patch.label = req.body.label.trim().slice(0, 80);
    // An empty key means "leave it alone" — the browser never had the real one.
    if (typeof req.body?.streamKey === "string" && req.body.streamKey.trim()) {
      patch.streamKey = req.body.streamKey.trim();
    }
    if (typeof req.body?.rtmpUrl === "string" && req.body.rtmpUrl.trim()) {
      patch.rtmpUrl = req.body.rtmpUrl.trim();
    }

    const updated = await storage.updateDestination(existing.id, patch);
    if (!updated) {
      res.status(404).json({ message: "Not found" });
      return;
    }
    res.json(publicDestination(updated));
  });

  /**
   * Attach or drop one destination on the broadcast that's already running.
   * Kept separate from editing on purpose: "enabled" means we're willing to
   * use it, "live" means it is carrying the show right now, and on show day
   * those must not be the same switch.
   */
  app.post("/api/admin/destinations/:id/live", requireAdmin, async (req, res) => {
    const d = await storage.getDestination(Number(req.params.id));
    if (!d) {
      res.status(404).json({ message: "Not found" });
      return;
    }
    const studio = await storage.getOrCreateStudio(d.eventId);
    if (!studio.broadcastEgressId && studio.status !== "Live") {
      res.status(409).json({ message: "Nothing is going out yet." });
      return;
    }
    const want = req.body?.live !== false;
    if (want === d.live) {
      res.json(publicDestination(d));
      return;
    }
    // A podcaster's channel before its time needs a deliberate "yes, it's a test".
    if (want && req.body?.test !== true) {
      const w = await channelWindow(d);
      if (!w.open) {
        res.status(409).json({ code: "not_yet", message: `Not their time yet: ${d.label || "this channel"} opens ${w.opensAt ? etLabel(w.opensAt) : "on the day"}. Anything sent now goes to their audience.` });
        return;
      }
    }
    try {
      if (!studio.broadcastEgressId) {
        // Live on the watch page only (no sender yet): the first outside destination starts one.
        if (!want) { res.json(publicDestination((await storage.updateDestination(d.id, { live: false }))!)); return; }
        const egressId = await startBroadcast(roomName(studio.id), [{ url: ingestUrl(d), label: d.label || d.platform }], templateBaseUrl(req));
        await storage.updateStudio(studio.id, { broadcastEgressId: egressId });
      } else {
        await updateBroadcastTargets(
          studio.broadcastEgressId,
          want ? [ingestUrl(d)] : [],
          want ? [] : [ingestUrl(d)],
        );
      }
    } catch (err: any) {
      res.status(502).json({ message: err?.message ?? "The broadcast wouldn't take that change." });
      return;
    }
    res.json(publicDestination((await storage.updateDestination(d.id, { live: want }))!));
  });

  app.delete("/api/admin/destinations/:id", requireAdmin, async (req, res) => {
    const existing = await storage.getDestination(Number(req.params.id));
    if (existing?.live) {
      const studio = await storage.getOrCreateStudio(existing.eventId);
      if (studio.broadcastEgressId) {
        await updateBroadcastTargets(studio.broadcastEgressId, [], [ingestUrl(existing)]).catch(() => {});
      }
    }
    await storage.deleteDestination(Number(req.params.id));
    res.json({ ok: true });
  });

  app.post("/api/admin/studio/record", requireAdmin, async (req, res) => {
    if (!isRecordingConfigured()) {
      res.status(503).json({ message: "Recording storage isn't set up yet." });
      return;
    }
    const { eventId, studio } = await adminStudio(req);
    const action = String(req.body?.action ?? "");

    if (action === "stop") {
      // Already over on LiveKit's side (the 3-hour cap, 5 Oct): clear it anyway so a new one can start.
      if (studio.recordingEgressId) await stopEgressById(studio.recordingEgressId).catch((err) => console.warn("Recording already stopped:", (err as Error).message));
      // The overlapping file from a roll-over stops with it.
      const retiring = await storage.getSetting(`retire_egress:${studio.id}`);
      if (retiring) {
        await stopEgressById(retiring).catch(() => {});
        await storage.setSetting(`retire_egress:${studio.id}`, "");
      }
      res.json(await storage.updateStudio(studio.id, { recordingEgressId: "", recordingSignupId: null }));
      return;
    }
    if (action !== "start") {
      res.status(400).json({ message: "Unknown action" });
      return;
    }
    if (studio.recordingEgressId) {
      res.status(409).json({ message: "Already recording this slot." });
      return;
    }
    const signupId = Number(req.body?.signupId) || 0;
    const signup = signupId ? await storage.getSignupById(signupId) : undefined;
    await ensureRecordingsBucket();

    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    const filepath = `event-${eventId}/${signup ? `slot-${signup.slotIndex}-` : ""}${stamp}.mp4`;
    const egressId = await startSegmentRecording(roomName(studio.id), filepath, templateBaseUrl(req));

    await storage.createRecording({
      eventId,
      studioId: studio.id,
      signupId: signup?.id ?? null,
      email: (signup?.email ?? "").toLowerCase().trim(),
      title: signup?.podcastName || studio.name,
      egressId,
      filepath,
    });
    res.json(await storage.updateStudio(studio.id, { recordingEgressId: egressId, recordingSignupId: signup?.id ?? null }));
  });

  app.get("/api/admin/recordings", requireAdmin, async (req, res) => {
    noStore(res);
    const eventId = Number(req.query.eventId) || undefined;
    res.json(await storage.listRecordings(eventId));
  });

  // ---- Studio: presentations (slide decks) ------------------------------------
  app.get("/api/admin/studio/presentations", requireAdmin, async (req, res) => {
    const studioId = numParam(req.query.studioId);
    if (!studioId) return res.status(400).json({ error: "studioId required" });
    res.json(await storage.listPresentations(studioId));
  });

  app.post(
    "/api/admin/studio/presentations",
    requireAdmin,
    (req, res, next) => {
      assetUpload.array("slides", 50)(req, res, (err: any) => {
        if (err) return res.status(400).json({ error: err.message });
        next();
      });
    },
    async (req: any, res: any) => {
      const studioId = numParam(req.body?.studioId);
      const name = typeof req.body?.name === "string" ? req.body.name.trim() || "Presentation" : "Presentation";
      if (!studioId) return res.status(400).json({ error: "studioId required" });
      const files: Express.Multer.File[] = req.files ?? [];
      const urls: string[] = [];
      for (let i = 0; i < files.length; i++) {
        const f = files[i];
        const key = `presentations/${studioId}/${Date.now()}-${i}.${f.originalname.split(".").pop() ?? "jpg"}`;
        const url = await uploadShowAsset(key, f.buffer, f.mimetype || "image/jpeg");
        urls.push(url);
      }
      const pres = await storage.createPresentation(studioId, name, urls);
      res.json({ ...pres, slides: urls.map((url, i) => ({ url, slideIndex: i })) });
    },
  );

  app.delete("/api/admin/studio/presentations/:id", requireAdmin, async (req, res) => {
    await storage.deletePresentation(numParam(req.params.id) ?? 0);
    res.json({ ok: true });
  });

  // ---- Audience figures --------------------------------------------------------
  //      What the connected accounts reach, for the sponsorship pages. Pulled
  //      only when somebody asks — every successful result costs a credit.

  /** Every connected account we could enrich, from the Upload-Post snapshot. */
  /**
   * Every handle we could enrich, connected or not.
   *
   * Upload-Post only knows about the five podcasters who went through its
   * connect flow. The other thirteen pasted a profile link at signup, and
   * those links carry a real platform and a real handle — which is exactly
   * what influencers.club takes. `source` says which is which, because a
   * derived handle is a guess from a typed URL and a connected one is not.
   */
  async function connectedHandles(): Promise<
    { email: string; platform: string; handle: string; consented: boolean; source: "connected" | "link" }[]
  > {
    const profiles = await storage.listCompleteProfiles();
    const signups = await storage.listSignups((await storage.getFeaturedEvent()).id);
    const linksByEmail = new Map<string, { socialLinks: string; youtubeUrl: string }>();
    for (const sg of signups) {
      if (sg.status === "cancelled") continue;
      linksByEmail.set(sg.email.trim().toLowerCase(), {
        socialLinks: sg.socialLinks ?? "",
        youtubeUrl: sg.youtubeUrl ?? "",
      });
    }

    const out: { email: string; platform: string; handle: string; consented: boolean; source: "connected" | "link" }[] = [];
    for (const p of profiles) {
      const connected = parseSocialAccounts(p.socialAccounts);
      const seen = new Set<string>();
      for (const a of connected) {
        const handle = String((a as { username?: string }).username ?? "").trim();
        // Facebook hands back a numeric page id, which is not a handle and
        // enriches to nothing. Skip rather than spend a credit finding out.
        if (!handle || /^\d+$/.test(handle)) continue;
        seen.add(String(a.platform));
        out.push({ email: p.email, platform: String(a.platform), handle, consented: p.shareAudienceStats, source: "connected" });
      }

      const typed = linksByEmail.get(p.email.trim().toLowerCase())
        ?? { socialLinks: p.socialLinks ?? "", youtubeUrl: p.youtubeUrl ?? "" };
      for (const a of deriveSocialAccounts([], typed.socialLinks, typed.youtubeUrl)) {
        if (seen.has(a.platform) || !a.username || /^\d+$/.test(a.username)) continue;
        seen.add(a.platform);
        out.push({ email: p.email, platform: a.platform, handle: a.username, consented: p.shareAudienceStats, source: "link" });
      }
    }
    return out;
  }

  app.get("/api/admin/audience", requireAdmin, async (_req, res) => {
    noStore(res);
    const rows = await storage.listSocialMetrics();
    let balance: unknown = null;
    if (isInfluencersConfigured()) balance = await credits().catch((e) => ({ error: (e as Error).message }));
    res.json({
      configured: isInfluencersConfigured(),
      handles: await connectedHandles(),
      metrics: rows.map((r) => ({ ...r, raw: r.raw ? "stored" : "" })),
      credits: balance,
    });
  });

  /**
   * Read the figures. `handle` does one account — spend a single credit and
   * look at the shape before committing to the rest.
   */
  app.post("/api/admin/audience/refresh", requireAdmin, async (req, res) => {
    if (!isInfluencersConfigured()) {
      res.status(503).json({ message: "No influencers.club key on this deployment." });
      return;
    }
    const only = String(req.body?.handle ?? "").trim().toLowerCase();
    const all = await connectedHandles();
    // Already answered for, unless this is a deliberate single-handle retry.
    const held = new Set(
      (await storage.listSocialMetrics())
        .filter((m) => !m.error && m.followers > 0)
        .map((m) => `${m.email.toLowerCase()}|${m.platform}`),
    );
    const wanted = all.filter((h) =>
      only ? h.handle.toLowerCase() === only : !held.has(`${h.email.toLowerCase()}|${h.platform}`),
    );
    if (wanted.length === 0) {
      res.status(400).json({ message: only ? "No connected account with that handle." : "No connected accounts to read." });
      return;
    }

    const now = new Date().toISOString();
    const done: { handle: string; platform: string; followers: number; error: string }[] = [];
    for (const h of wanted) {
      try {
        const m = await enrichHandle(h.platform, h.handle);
        // One request answers for every network they could match this creator
        // to, and we have already paid for all of it — so all of it is stored,
        // not just the platform whose handle we happened to have.
        const rows = m.platforms.length
          ? m.platforms
          : [{ platform: h.platform, handle: h.handle, followers: m.followers, engagementRate: m.engagementRate, avgViews: m.avgViews, avgLikes: m.avgLikes, credibility: m.credibility, audience: m.audience, raw: m.raw }];
        for (const r of rows) {
          await storage.upsertSocialMetric({
            email: h.email,
            platform: r.platform,
            handle: r.handle || h.handle,
            followers: r.followers,
            engagementRate: r.engagementRate,
            avgViews: r.avgViews,
            avgLikes: r.avgLikes,
            credibility: r.credibility,
            audience: r.audience ? JSON.stringify(r.audience).slice(0, 20000) : "",
            // Kept so the readers can be corrected without spending again.
            raw: JSON.stringify(r.raw).slice(0, 60000),
            error: "",
            fetchedAt: now,
          });
        }
        done.push({ handle: h.handle, platform: rows.map((r) => `${r.platform}:${r.followers}`).join(" "), followers: m.followers, error: "" });
      } catch (err) {
        const message = (err as Error).message.slice(0, 400);
        await storage.upsertSocialMetric({
          email: h.email, platform: h.platform, handle: h.handle,
          followers: 0, engagementRate: "", avgViews: 0, avgLikes: 0, credibility: "",
          audience: "", raw: "", error: message, fetchedAt: now,
        });
        done.push({ handle: h.handle, platform: h.platform, followers: 0, error: message });
      }
    }
    res.json({ read: done.length, results: done });
  });

  /** One stored response in full, to learn the provider's real field names. */
  app.get("/api/admin/audience/raw/:id", requireAdmin, async (req, res) => {
    noStore(res);
    const row = (await storage.listSocialMetrics()).find((r) => r.id === Number(req.params.id));
    if (!row) {
      res.status(404).json({ message: "No such row." });
      return;
    }
    res.type("application/json").send(row.raw || "{}");
  });

  /**
   * The public figure for the sponsorship pages.
   *
   * Only podcasters who opted in are counted, and the shape says plainly that
   * a combined following is not deduplicated reach — a sponsor's marketing
   * team discounts a sum, and rightly.
   */
  app.get("/api/audience-summary", async (_req, res) => {
    publicCache(res, 300);
    const rows = (await storage.listSocialMetrics()).filter((r) => !r.error && r.followers > 0);
    const profiles = await storage.listCompleteProfiles();
    const consenting = new Set(profiles.filter((p) => p.shareAudienceStats).map((p) => p.email));
    const counted = rows.filter((r) => consenting.has(r.email));
    const byPlatform: Record<string, number> = {};
    for (const r of counted) byPlatform[r.platform] = (byPlatform[r.platform] ?? 0) + r.followers;
    const dates = counted.map((r) => r.fetchedAt).filter(Boolean).sort();
    res.json({
      shows: new Set(counted.map((r) => r.email)).size,
      accounts: counted.length,
      combinedFollowing: counted.reduce((n, r) => n + r.followers, 0),
      byPlatform,
      /** Said out loud so the page can't imply otherwise. */
      deduplicated: false,
      asOf: dates[dates.length - 1] ?? "",
    });
  });

  // ---- The studio agent ----------------------------------------------------------
  //      A long-lived worker that lives outside this function: it joins rooms
  //      to caption them, and cuts clips out of each recording once the
  //      recorder is done. It authenticates with one shared token, held only
  //      by that worker — never in a browser, so these routes are not part of
  //      the admin surface and never touch an admin session.
  function agentToken(): string {
    return (process.env.AGENT_TOKEN || "").trim();
  }

  function requireAgent(req: Request, res: Response, next: NextFunction) {
    const want = agentToken();
    if (!want) {
      res.status(503).json({ message: "No agent token configured on this deployment." });
      return;
    }
    const got = (req.header("x-agent-token") || "").trim();
    // Both sides are already secrets of the same length in practice; compare
    // in constant time anyway so a mismatch leaks nothing about the prefix.
    const a = Buffer.from(got);
    const b = Buffer.from(want);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      res.status(401).json({ message: "Bad agent token." });
      return;
    }
    next();
  }

  /** Captions as they happen. The agent batches, so one call carries many lines. */
  app.post("/api/agent/transcript", requireAgent, async (req, res) => {
    const parsed = transcriptBatchSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ message: fromError(parsed.error).toString() });
      return;
    }
    const studio = await storage.getStudioById(parsed.data.studioId);
    if (!studio) {
      res.status(404).json({ message: "No such studio." });
      return;
    }
    const written = await storage.appendTranscript(studio.id, studio.eventId, parsed.data.lines);
    res.json({ written });
  });

  /**
   * Take the next recording that needs clipping.
   *
   * Everything the worker needs comes back in one response — a link to the
   * file and the transcript we already captured live — so it never needs
   * database or storage credentials of its own.
   */
  /**
   * The gold line under a clip's title: the show's name. It used to fall back
   * to the recording's title, and an uploaded episode's title ("Devil Dawg
   * Double Dare Ep 5 with Genius Network Founder, Joe Polish") ran off the band.
   */
  async function showNameFor(rec: { signupId: number | null; email: string; title: string }): Promise<string> {
    const signup = rec.signupId ? await storage.getSignupById(rec.signupId) : undefined;
    if (signup?.podcastName?.trim()) return signup.podcastName.trim();
    const profile = rec.email ? await storage.getProfileByEmail(rec.email) : undefined;
    return profile?.podcastName?.trim() || rec.title;
  }

  registerZoom(app);
  registerRecordingReminders(app);
  registerExtensionApi(app);
  registerMusic(app, requireAdmin);
  registerReview(app);
  registerSponsorFinder(app, requireAdmin);
  registerPodcastStats(app);
  registerHosting(app, requireAgent);
  registerEpisodeVoiced(app, requireAgent, requireAdmin);
  registerIntroOutro(app);
  registerRadioLibrary(app, requireAgent);
  registerMediaCheck(app, requireAgent);
  registerRecordingTracks(app, requireAgent, requireAdmin);
  registerBioAgent(app, requireAgent);
  registerGuests(app, requireAdmin);
  registerGuestInvites(app, requireHostSession);
  // MilitaryVoices for Claude and ChatGPT (28 Nov): behind connector:mode, off until the end-to-end Claude test passes.
  registerConnectorOAuth(app, requireHostSession);
  registerConnectorMcp(app);
  registerGuestBrief(app, requireHostSession, requireAdmin);
  // Military Voices LIVE, phase 1 (Packet A, 26 Nov): /api/production/* (its own prefix: /api/live/:handle is the creators' watch API), behind live:on (admins and the two test logins until then).
  registerLive(app);
  registerCaptures(app, requireAdmin, (req) => getAdminEmail(req) ?? "");
  registerStreamIn(app);
  registerIngest(app, requireAdmin);
  registerRadioStreamIn(app);
  registerMail(app, requireAdmin);
  registerContactProfile(app, requireAdmin);
  registerShowMove(app, requireAdmin);
  registerTrash(app, requireHostSession);
  registerMyStudio(app, requireHostSession, { youtubeToken, requireAdmin });
  registerNewsletter(app, requireHostSession, requireAdmin);
  // Conversation starters: the hidden listener on the Alex VPS (agent/starters.ts) asks these with the agent token.
  registerStarters(app, requireAgent, requireAdmin);
  // Live captions (30 Nov): the captions worker on the Alex VPS (agent/liveCaptions.ts), the host's two settings, the .srt/.vtt.
  registerLiveCaptions(app, { requireHostSession, requireAgent, requireAdmin });
  // Booth captions (10 Dec): the free whisper.cpp worker on the Alex VPS (agent/boothCaptions.ts) asks which Radio booking is on air.
  registerBoothCaptions(app, requireAgent);
  registerCreatorTravel(app, requireHostSession, requireAdmin);
  registerCreatorHotels(app, requireHostSession);
  registerPostifyCredits(app, requireHostSession, requireAdmin);
  registerYoutubeKey(app, requireHostSession, requireAdmin);
  registerLinkedin(app, requireHostSession, requireAdmin);
  addHealthCheck({ key: "linkedin-live", db: true, name: "LinkedIn Live", group: "Social and podcasts", powers: "Studios going live on a connected LinkedIn profile or Page", run: linkedinHealth });
  registerLivePage(app, requireHostSession);
  registerShowLogo(app, requireHostSession);
  registerShortcuts(app, requireHostSession);
  registerRoomKit(app, requireHostSession);
  registerFreesoundImport(app, requireAdmin);
  registerNudges(app, requireAdmin);
  registerCreatorCampaigns(app, requireHostSession);
  registerMagazine(app, requireAdmin, requireAgent);
  registerBioPrefill(app, requireAdmin);
  registerMagazineStats(app, requireAdmin);
  registerPlatformAnalytics(app, requireAdmin);
  registerYearInNumbers(app, requireAdmin);
  registerFinances(app, requireAdmin);
  registerClipFraming(app, requireHostSession, requireAgent, { showName: (rec) => showNameFor(rec) });
  registerWorldLabs(app, requireAdmin);
  registerSite(app, requireHostSession, requireAdmin);
  registerGtm(app, requireAdmin);
  registerSocialImages(app, requireHostSession, requireAdmin);
  registerFacebookOff(app, requireAdmin);
  registerSocialCleanup(app, requireAdmin);
  registerPostCovers(app);
  registerPromo(app, requireAdmin);
  registerMarathonFounding(app, requireAdmin);
  registerShareLogin(app, requireAdmin);
  registerRecordingIn(app, requireHostSession, requireAdmin, packageSentIn);
  registerNameFix(app, requireHostSession);
  registerSpellings(app, requireHostSession);
  // The booking page (/<handle>/book): settings, open times, bookings, /<handle>/meet and the calendar cron.
  registerBookingTemplates(app, requireHostSession);
  registerBooking(app, requireHostSession, requireAdmin);
  registerHealth(app, requireAdmin);
  // Track R (26 Nov): the MV events list for the admin picker, with the featured-event fallback counts.
  registerMvEvents(app, requireAdmin);
  registerNotices(app, requireAdmin, requireHostSession);
  registerSurvey(app, requireAdmin);
  registerSms(app, requireAdmin);
  registerHelpDesk(app, requireAdmin);
  registerHelpReplies(app, requireAdmin);
  registerHelpKb(app, requireAdmin);
  registerAccountFactsAdmin(app, requireAdmin);
  registerGuide(app, requireHostSession, requireAdmin);
  registerSceneLog(app, requireAdmin);
  registerPeople(app, requireAdmin);
  registerDirectories(app, requireAdmin);
  registerListenLinks(app, requireAdmin);
  registerOrganizer(app, requireHostSession, requireAdmin);
  registerAddToEvents(app, requireHostSession, requireAdmin);
  registerProjects(app, requireAdmin);
  registerTeamDesk(app, requireAdmin);
  registerAdminOverview(app, requireAdmin);
  registerOrgs(app, requireHostSession, requireAdmin);
  registerProspects(app, requireAdmin);
  registerBrandsFit(app, requireAdmin);
  registerMainShow(app, requireAdmin);
  registerDomainMove(app, requireAdmin);
  registerSpotifyFollow(app);
  registerTravel(app);
  registerShowFinder(app, requireHostSession);
  registerRequests(app, requireHostSession, requireAdmin);
  registerPodcastIntake(app, requireHostSession);
  registerEditorSend(app, requireHostSession);
  registerDeviceCheck(app);
  registerGreenRoomChat(app, requireAdmin, requireHostSession, studioHostEmails);
  registerAutomations(app, requireAdmin, {
    unsubscribeUrl: (req, email) => unsubscribeUrl(req, email),
    resolveRecipients: (segment, eventId) => resolveBroadcastRecipients({ segment, eventId } as BroadcastRow),
  });
  registerBioPage(app);
  registerAskShow(app, requireAgent);
  registerLayoutSuggest(app, requireAgent);
  registerLayoutDefault(app, requireHostSession);

  /** The worker has fetched an import (Zoom): the file is in storage now. */
  /** The worker's note on the way out (signal, memory): the last 30, for working out why it restarts. */
  app.post("/api/agent/worker-note", requireAgent, async (req, res) => {
    const text = String(req.body?.text ?? "").slice(0, 400);
    if (text) {
      const prev = JSON.parse((await storage.getSetting("worker_notes").catch(() => "")) || "[]") as string[];
      await storage.setSetting("worker_notes", JSON.stringify([`${new Date().toISOString()} ${text}`, ...prev].slice(0, 30)));
    }
    res.json({ ok: true });
  });

  app.post("/api/agent/imports/:id/done", requireAgent, async (req, res) => {
    const key = typeof req.body?.key === "string" && /^clean\/[\w.-]+$/.test(req.body.key) ? req.body.key : "";
    if (!key) return res.status(400).json({ message: "No file." });
    const moved = await storage.finishImport(Number(req.params.id), { url: key, durationSec: Number(req.body?.durationSec) || 0, sizeBytes: Number(req.body?.sizeBytes) || 0 });
    res.json({ ok: true });
    if (moved?.email) pushAfter(moved.email, { title: "Your recording is in your Library", body: `${moved.title || "Your recording"} is ready to Pōstify.`, url: `/host/dashboard/postify?rec=${moved.id}`, tag: `import-${moved.id}` });
    // It came in by itself (Zoom's event or their import link): tell them it's
    // in. `moved` is set only on the call that took it from Importing to Ready,
    // so a retried or doubled "done" can't send it twice.
    if (moved?.email) {
      let src: { provider?: string; auto?: boolean } = {};
      try { src = JSON.parse(moved.importSource || "{}"); } catch { src = {}; }
      if (src.auto === true && (src.provider === "zoom" || src.provider === "link")) {
        const mail = sendImportReadyEmail({ to: moved.email, recordingId: moved.id, title: moved.title, startedAt: moved.startedAt, durationSec: moved.durationSec, provider: src.provider })
          .catch((err) => { console.error("Import-ready email failed:", (err as Error).message); return false; });
        // After the reply, so the worker never waits on it; kept alive on Vercel.
        try { waitUntil(mail); } catch { /* not on Vercel */ }
        // And to their editor, if they asked for that.
        const editors = sendToEditors(moved);
        try { waitUntil(editors); } catch { /* not on Vercel */ }
        // A post-production package account: clips and the guest card start by themselves.
        if (src.provider === "zoom") { const pkg = startPackage(moved).catch((err) => console.error("Package start failed:", (err as Error).message)); try { waitUntil(pkg); } catch { /* not on Vercel */ } }
      }
    }
  });
  app.post("/api/agent/imports/:id/failed", requireAgent, async (req, res) => {
    await storage.failImport(Number(req.params.id), String(req.body?.error ?? "Couldn't bring it in."));
    res.json({ ok: true });
  });

  app.post("/api/agent/clip-jobs/claim", requireAgent, async (req, res) => {
    // The worker asking for work is how System health knows it's alive.
    void beat("worker");
    // "Edit text" first: a minute's work someone is watching the screen for.
    // Only to a worker that says it can: an older one would read the job as
    // "clip this whole recording" and remake every clip in it.
    const canEdit = Array.isArray(req.body?.can) && req.body.can.includes("edit");
    const edit = canEdit ? await storage.claimClipEdit() : undefined;
    if (edit) {
      const rec = await storage.getRecording(edit.recordingId);
      let cleanKey = "";
      try { cleanKey = rec?.clean ? (JSON.parse(rec.clean) as CleanResult).videoKey ?? "" : ""; } catch { cleanKey = ""; }
      // The same file the clip was cut from: a recording of two minutes or less is cut from its cleaned copy (shared/clipSource.ts).
      const from = cleanKey && cutFromClean(edit, rec?.clean) ? cleanKey : rec?.url ?? "";
      const url = from ? (/^https?:\/\//i.test(from) ? from : await signedRecordingUrl(from, 7200).catch(() => "")) : "";
      // The picture as they placed it themselves, for the view it has now (server/clipFraming.ts). null: it couldn't be read.
      const framing = await framingForWorker(edit).catch((err) => { console.error("[clip framing]", (err as Error).message); return null; });
      if (!rec || !url || framing === null) {
        await storage.updateClip(edit.id, { editStatus: "failed", editError: "The recording couldn't be opened.", ...(edit.editShapes.startsWith("only:") ? { editShapes: "" } : {}) });
      } else {
        res.json({
          job: {
            recordingId: rec.id,
            title: rec.title,
            durationSec: rec.durationSec,
            downloadUrl: url,
            show: edit.editSubtitle,
            host: "",
            transcript: [],
            // The recording's own choices (the Radio stack, single, ...): without them an edit remade the clip as a plain crop.
            // ...and this clip's own layout, when one was picked on Make clip, or its view (both people, or one: shared/clipView.ts).
            options: { ...parseClipOptions(rec.clipOptions), ...(["stacked", "side", "single", "radio", "both"].includes(edit.editLayout) ? { layout: edit.editLayout as "stacked" | "side" | "single" | "radio" | "both" } : {}) },
            layoutDefault: await getLayoutDefault(rec.email),
            clipEdit: {
              clipId: edit.id, title: edit.editTitle, subtitle: edit.editSubtitle, startSec: edit.startSec, endSec: edit.endSec,
              // Remake only the shapes this clip has.
              // "only:vertical": a remake of just those shapes (Andrew, 24 Nov: Riccoh's 474 verticals as Stacked, the rest kept).
              shapes: edit.editShapes.startsWith("only:")
                ? edit.editShapes.slice(5).split(",").filter((x) => ["vertical", "square", "wide"].includes(x))
                : edit.verticalUrl || edit.squareUrl || edit.url
                ? [edit.verticalUrl && "vertical", edit.squareUrl && "square", edit.url && "wide"].filter(Boolean)
                : edit.editShapes.split(",").filter(Boolean),
              style: (() => { try { return edit.captionStyle ? JSON.parse(edit.captionStyle) : null; } catch { return null; } })(),
              // A name the host corrected ("Fix a name"): the worker hears the audio again on every remake, so it swaps the spelling in the words it burns in.
              fix: await nameFixFor(rec.id),
              ...(framing ? { framing } : {}),
            },
            // ...and the show's spelling list, the same way.
            fixes: await fixesForRecording(rec),
          },
        });
        return;
      }
    }
    // "Suggest edits": someone's waiting on the Edit episode screen for it.
    if (Array.isArray(req.body?.can) && req.body.can.includes("suggest")) {
      const sugRec = await storage.claimEditSuggest();
      if (sugRec) {
        let sug: { source?: string } = {};
        try { sug = JSON.parse(sugRec.editSuggest); } catch { sug = {}; }
        let clean: CleanResult | null = null;
        try { clean = sugRec.clean ? JSON.parse(sugRec.clean) : null; } catch { clean = null; }
        const key = sug.source === "clean" ? clean?.videoKey : sugRec.url;
        const src = key ? (/^https?:\/\//i.test(key) ? key : await signedRecordingUrl(key, 6 * 3600).catch(() => "")) : "";
        if (!src) {
          await storage.setEditSuggest(sugRec.id, JSON.stringify({ ...sug, status: "failed", error: "The episode couldn't be opened.", at: new Date().toISOString() }));
        } else {
          const profile = await storage.getProfileByEmail(sugRec.email).catch(() => undefined);
          return res.json({
            job: {
              recordingId: sugRec.id, title: sugRec.title, durationSec: sugRec.durationSec, downloadUrl: src,
              show: profile?.podcastName ?? "", host: profile?.hostName ?? "", transcript: [],
              suggestEdits: { source: sug.source === "clean" ? "clean" : "original" },
              // The original's transcript from the first run saves transcribing it again.
              ...(sug.source !== "clean" ? { transcript: storedTranscript(sugRec.transcriptJson) } : {}),
            },
          });
        }
      }
    }
    // "Add music": seconds of work per clip, and someone's watching for it.
    if (Array.isArray(req.body?.can) && req.body.can.includes("music")) {
      const mixRec = await storage.claimMusicMix();
      if (mixRec) {
        const mix = parseMusicMix(mixRec.musicMix);
        const track = mix?.key ? await storage.getMusic(mix.key) : undefined;
        const clipRows = await storage.listClips(mixRec.id);
        if (!mix || !track?.url || !clipRows.length) {
          await storage.setMusicMix(mixRec.id, JSON.stringify({ ...(mix ?? {}), status: "failed", error: "That track or the clips couldn't be found." }));
        } else {
          return res.json({
            job: {
              recordingId: mixRec.id, title: mixRec.title, durationSec: mixRec.durationSec, downloadUrl: "", show: "", host: "", transcript: [],
              musicMix: {
                url: await signedRecordingUrl(track.url, 3 * 3600),
                name: track.name,
                // Nothing said in any clip: the track plays at full level rather than under a voice.
                silent: clipRows.every((c) => !c.transcript.trim()),
                clips: clipRows.map((c) => ({ id: c.id, ...(mix.orig?.[String(c.id)] ?? { url: c.url, verticalUrl: c.verticalUrl, squareUrl: c.squareUrl }) })),
              },
            },
          });
        }
      }
    }
    // A file for a run of show to check before it can go on air (Packet B3, 29 Nov): someone's waiting on the Run of show screen.
    if (Array.isArray(req.body?.can) && req.body.can.includes("media-check") && req.body?.quickOnly !== true) {
      const mc = await claimMediaCheck().catch((err) => { console.error("Media check claim failed:", err); return null; });
      if (mc) return res.json({ job: { recordingId: mc.id, title: mc.tag || `media check ${mc.id}`, durationSec: 0, downloadUrl: mc.url, show: "", host: "", transcript: [], mediaCheck: { id: mc.id } } });
    }
    // The worker's quick lane (8 Oct): text edits and music only, so they never wait behind a long job.
    if (req.body?.quickOnly === true) return res.json({ job: null });
    // A show's segment to cut from the day's recording, for the magazine: quick, one MP3.
    if (Array.isArray(req.body?.can) && req.body.can.includes("segment-cut")) {
      const sc = await claimSegmentCut().catch((err) => { console.error("Segment cut claim failed:", err); return null; });
      if (sc) return res.json({ job: { recordingId: sc.id, title: sc.title, durationSec: sc.durationSec, downloadUrl: sc.downloadUrl, show: "", host: "", transcript: [], segmentCut: { id: sc.id, startSec: sc.startSec, durationSec: sc.durationSec } } });
    }
    // A podcast episode to turn from a Library video into audio: quick, and someone is waiting to publish.
    if (Array.isArray(req.body?.can) && req.body.can.includes("episode-audio")) {
      const ea = await claimEpisodeAudio().catch((err) => { console.error("Episode audio claim failed:", err); return null; });
      if (ea) return res.json({ job: { recordingId: ea.id, title: ea.title, durationSec: ea.durationSec, downloadUrl: ea.recordingUrl, show: "", host: "", transcript: [], episodeAudio: { episodeId: ea.id } } });
    }
    // A podcast episode that wants its show's intro, outro or a sponsor spot put on: quick; the original audio is never touched.
    if (Array.isArray(req.body?.can) && (req.body.can.includes("episode-bookends") || req.body.can.includes("episode-stitch"))) {
      const canStitch = req.body.can.includes("episode-stitch");
      const eb = await claimEpisodeBookends(canStitch, req.body.can.includes("episode-segments")).catch((err) => { console.error("Episode bookends claim failed:", err); return null; });
      if (eb && canStitch) return res.json({ job: { recordingId: eb.id, title: eb.title, durationSec: eb.durationSec, downloadUrl: eb.audioUrl, show: "", host: "", transcript: [], episodeStitch: { episodeId: eb.id, parts: eb.parts, sig: eb.sig, spots: eb.spots, sources: eb.sources, segments: eb.segments } } });
      if (eb) return res.json({ job: { recordingId: eb.id, title: eb.title, durationSec: eb.durationSec, downloadUrl: eb.audioUrl, show: "", host: "", transcript: [], episodeBookends: { episodeId: eb.id, introUrl: eb.introUrl, outroUrl: eb.outroUrl, sig: eb.sig } } });
    }
    // A published episode that is having its show's voiced intro and outro put on (22 Dec 2026): one at a time, by the team.
    if (Array.isArray(req.body?.can) && req.body.can.includes("episode-voiced")) {
      const ev = await claimVoicedSwap().catch((err) => { console.error("Episode voiced claim failed:", err); return null; });
      if (ev) return res.json({ job: { recordingId: ev.id, title: ev.title, durationSec: ev.durationSec, downloadUrl: ev.audioUrl, show: "", host: "", transcript: ev.transcript, episodeVoiced: { episodeId: ev.id, voiced: ev.voiced } } });
    }
    // Separate tracks (Pro, 22 Dec): a finished recording's people to line up, pad and zip. Someone is waiting on the files.
    if (Array.isArray(req.body?.can) && req.body.can.includes("tracks")) {
      const tj = await claimTracksJob().catch((err) => { console.error("Tracks claim failed:", err); return null; });
      if (tj) return res.json({ job: { recordingId: tj.recordingId, title: tj.title, durationSec: tj.mainDurSec, downloadUrl: tj.mainUrl, show: "", host: "", transcript: [], tracks: tj } });
    }
    // A Radio show to cut out of the day's recording into its host's Library (once every half minute at most).
    if (Array.isArray(req.body?.can) && req.body.can.includes("radio-cut")) {
      const rc = await claimRadioShowCut().catch((err) => { console.error("Radio cut claim failed:", err); return null; });
      if (rc) return res.json({ job: { recordingId: rc.signupId, title: rc.title, durationSec: rc.durationSec, downloadUrl: rc.srcUrl, show: "", host: "", transcript: [], radioCut: { signupId: rc.signupId, ss: rc.ss, dur: rc.dur, copies: rc.copies } } });
    }
    // A recording to bring in (Zoom), if this worker can: quick, and someone's Library is waiting on it.
    if (Array.isArray(req.body?.can) && req.body.can.includes("import")) {
      const imp = await storage.claimImport();
      if (imp) {
        const from = await importFetch(imp).catch(() => null);
        if (!from) {
          await storage.failImport(imp.id, "Zoom isn't connected any more, so the recording couldn't be fetched.");
        } else {
          return res.json({ job: { recordingId: imp.id, title: imp.title, durationSec: imp.durationSec, downloadUrl: from.url, show: "", host: "", transcript: [], importFrom: { headers: from.headers } } });
        }
      }
    }
    let rec = await storage.claimClipJob();
    // Nothing to clip: an "Edit episode" to make, if this worker can.
    if (!rec && Array.isArray(req.body?.can) && req.body.can.includes("episode-edit")) {
      const ed = await storage.claimEpisodeEdit();
      if (ed) {
        let e: EpisodeEdit | null = null;
        try { e = JSON.parse(ed.episodeEdit); } catch { e = null; }
        let clean: CleanResult | null = null;
        try { clean = ed.clean ? JSON.parse(ed.clean) : null; } catch { clean = null; }
        const key = e?.source === "clean" ? clean?.videoKey : ed.url;
        const sign = async (k?: string) => (!k ? "" : /^https?:\/\//i.test(k) ? k : await signedRecordingUrl(k, 6 * 3600).catch(() => ""));
        const src = await sign(key);
        if (!e || !src) {
          await storage.setEpisodeEdit(ed.id, JSON.stringify({ ...(e ?? {}), status: "failed", error: "The episode couldn't be opened.", at: new Date().toISOString() }));
        } else {
          return res.json({
            job: {
              recordingId: ed.id, title: ed.title, durationSec: ed.durationSec, downloadUrl: src, show: "", host: "",
              // Who talks when, for "focus on the speaker": the stored transcript, moved onto the clean version's timeline when that's the source.
              transcript: !e.focus && !e.voiced ? [] : storedTranscript(ed.transcriptJson).map((l) => (e!.source === "clean" && clean ? { ...l, startSec: toCleanTime(l.startSec, clean), endSec: toCleanTime(l.endSec, clean) } : l)),
              episodeEdit: {
                focus: !!e.focus,
                trimStart: e.trimStart, trimEnd: e.trimEnd, cuts: e.cuts ?? [], introUrl: await sign(e.introKey), outroUrl: await sign(e.outroKey), introTransition: e.introTransition ?? "fade", outroTransition: e.outroTransition ?? "fade", gain: e.gain,
                cardSec: e.cardSec, cardMusicUrl: e.cardMusicKey ? await sign((await storage.getMusic(e.cardMusicKey))?.url) : "",
                ...(e.voiced ? { voiced: { ...e.voiced.preset, intro: e.voiced.intro !== false, outro: e.voiced.outro !== false, guestName: e.voiced.guestName, introText: e.voiced.introText, soloCheck: e.voiced.soloCheck || undefined, findGuest: e.voiced.findGuest || undefined, title: ed.title, bedUrl: await sign(e.voiced.preset.bedKey), outroAudioUrl: e.voiced.preset.outroAudioKey ? await sign(e.voiced.preset.outroAudioKey) : undefined } } : {}),
                // Music under parts of it: each track's file, signed, with where it goes in the episode.
                music: (await Promise.all((e.music ?? []).map(async (m) => { const t = await storage.getMusic(m.key); const url = t?.url ? await sign(t.url) : ""; return url ? { url, from: m.from, to: m.to, level: m.level } : null; }))).filter(Boolean),
              },
            },
          });
        }
      }
    }
    // Nothing to clip: maybe a clean episode to (re)make on its own.
    let cleanOnly = false;
    // Its clips are being made again, and a clean episode follows them.
    if (rec) await allowClean(rec.id).catch((err) => console.error("Couldn't allow the clean again:", err));
    if (!rec) {
      rec = await claimCleanJob();
      cleanOnly = Boolean(rec);
    }
    // Nothing to clip: an episode for Ask my show to learn (transcribe).
    if (!rec && Array.isArray(req.body?.can) && req.body.can.includes("transcript")) {
      const tr = await claimTranscript().catch((err) => { console.error("Transcript claim failed:", err); return null; });
      if (tr) return res.json({ job: { recordingId: tr.id, title: tr.title, durationSec: 0, downloadUrl: tr.url, show: "", host: "", transcript: [], transcriptJob: { id: tr.id } } });
    }
    // Nothing else: a still from an episode's video, for its picture.
    if (!rec && Array.isArray(req.body?.can) && req.body.can.includes("episode-still")) {
      const st = await claimEpisodeStill().catch((err) => { console.error("Episode still claim failed:", err); return null; });
      if (st) return res.json({ job: { recordingId: st.id, title: st.title, durationSec: st.durationSec, downloadUrl: st.url, show: "", host: "", transcript: [], episodeStill: { episodeId: st.id } } });
    }
    // Nothing else: an audio-only episode to make into a video (cover art and a sound wave).
    if (!rec && Array.isArray(req.body?.can) && req.body.can.includes("episode-video")) {
      const vd = await claimEpisodeVideo().catch((err) => { console.error("Episode video claim failed:", err); return null; });
      if (vd) return res.json({ job: { recordingId: vd.id, title: vd.title, durationSec: vd.durationSec, downloadUrl: vd.audioUrl, show: "", host: "", transcript: [], episodeVideo: { episodeId: vd.id, artUrl: vd.artUrl } } });
    }
    // Nothing else: a living photo to make smaller for phones.
    if (!rec && Array.isArray(req.body?.can) && req.body.can.includes("living-squeeze")) {
      const lv = await claimLivingSqueeze().catch((err) => { console.error("Living squeeze claim failed:", err); return null; });
      if (lv) return res.json({ job: { recordingId: lv.id, title: "Living photo", durationSec: 5, downloadUrl: lv.url, show: "", host: "", transcript: [], livingSqueeze: { pageId: lv.id, kind: lv.kind } } });
    }
    // Nothing else to do: copy a moved show's episode from the old host into our storage.
    if (!rec && Array.isArray(req.body?.can) && req.body.can.includes("episode-copy")) {
      const cp = await claimEpisodeAudio("copy").catch((err) => { console.error("Episode copy claim failed:", err); return null; });
      if (cp) return res.json({ job: { recordingId: cp.id, title: cp.title, durationSec: cp.durationSec, downloadUrl: cp.recordingUrl, show: "", host: "", transcript: [], episodeAudio: { episodeId: cp.id, copy: true, mime: cp.mime } } });
    }
    // Last of all, and only for a worker that can: look at a recording for two people on screen (a suggestion; nothing is rendered).
    if (!rec && Array.isArray(req.body?.can) && req.body.can.includes("layout")) {
      const lp = await storage.claimLayoutProbe().catch((err) => { console.error("Layout probe claim failed:", err); return undefined; });
      if (lp) {
        const src = /^https?:\/\//i.test(lp.url) ? lp.url : await signedRecordingUrl(lp.url, 3600).catch(() => "");
        if (src) return res.json({ job: { recordingId: lp.id, title: lp.title, durationSec: lp.durationSec, downloadUrl: src, show: "", host: "", transcript: [], layoutProbe: {} } });
        await storage.setLayoutSuggestion(lp.id, JSON.stringify({ status: "failed", at: new Date().toISOString() }));
      }
    }
    if (!rec) {
      res.json({ job: null });
      return;
    }
    let downloadUrl = "";
    try {
      // Normally a storage path that gets signed. An absolute URL is passed
      // straight through, which is what lets a clip job be pointed at a file
      // that never came from an egress — an old episode, or a test run before
      // anybody has actually been on air.
      downloadUrl = !rec.url
        ? ""
        : /^https?:\/\//i.test(rec.url)
          ? rec.url
          : await signedRecordingUrl(rec.url, 7200);
    } catch (err) {
      console.error("Couldn't sign a recording for the clipper:", err);
    }
    if (!downloadUrl) {
      await storage.setClipStatus(rec.id, "failed", "The recording couldn't be signed for download.");
      res.json({ job: null });
      return;
    }

    // The transcript is already ours: the captioning agent wrote it while the
    // segment was going out. Offsets are relative to the start of the file, so
    // the worker can cut straight from them.
    const startMs = Date.parse(rec.startedAt);
    const endMs = rec.endedAt ? Date.parse(rec.endedAt) : startMs + rec.durationSec * 1000;
    const live = Number.isFinite(startMs)
      ? (await storage.transcriptBetween(rec.studioId, startMs, endMs)).map((l) => ({
          speaker: l.speaker,
          text: l.text,
          startSec: Math.max(0, (Number(l.startMs) - startMs) / 1000),
          endSec: Math.max(0, (Number(l.endMs) - startMs) / 1000),
        }))
      : [];
    // No studio transcript (an upload, an import): the one a previous run made, if there is one.
    // The show's spelling list, on the words it picks from and titles with (and sent on for the words it hears itself).
    const fixes = await fixesForRecording(rec);
    const lines = (live.length ? live : storedTranscript(rec.transcriptJson)).map((l) => (fixes.length ? { ...l, text: swapAll(l.text, fixes).text } : l));

    // Picked up again after the worker was stopped mid-job (8 Oct: it was restarted every five
    // minutes and started from scratch each time): the same moments, and only the clips not yet made.
    let resume: { moments: unknown[]; done: string[] } | undefined;
    if (!cleanOnly && (await storage.getSetting(`clip-resume:${rec.id}`).catch(() => ""))) {
      await storage.setSetting(`clip-resume:${rec.id}`, "").catch(() => {});
      let plan: unknown[] = [];
      try { plan = JSON.parse((await storage.getSetting(`clip-plan:${rec.id}`)) || "[]"); } catch { plan = []; }
      if (Array.isArray(plan) && plan.length) {
        const have = await storage.listClips(rec.id);
        resume = { moments: plan, done: have.map((c) => `${c.startSec}-${c.endSec}`) };
        // The next clip adds to these rather than replacing them as a fresh run's first would.
        await storage.setClipProgress(rec.id, JSON.stringify({ stage: "render", streamed: have.length, finished: have.length, detail: `${have.length} of ${plan.length} ready`, at: new Date().toISOString() }));
      }
    }

    res.json({
      job: {
        recordingId: rec.id,
        title: rec.title,
        durationSec: rec.durationSec,
        downloadUrl,
        resume,
        show: await showNameFor(rec),
        host: (rec.signupId ? (await storage.getSignupById(rec.signupId))?.hostName : "") ?? "",
        transcript: lines,
        fixes,
        cleanOnly,
        // Room "Mark a clip": the moments the host marked live, for the moment picker.
        options: { ...parseClipOptions(rec.clipOptions), ...(await marksFor(rec.id).then((m) => (m.length ? { marks: m } : {})).catch(() => ({}))) },
        layoutDefault: await getLayoutDefault(rec.email),
        // The track they picked to play under the clips.
        music: await (async () => {
          const key = parseClipOptions(rec.clipOptions).music;
          const t = key ? await storage.getMusic(key) : undefined;
          return t?.url ? { url: await signedRecordingUrl(t.url, 6 * 3600), name: t.name } : undefined;
        })(),
        // Pro makes 6 clips an episode; everyone else the clipper's own count.
        clipCount: await (async () => {
          const sub = rec.email ? await storage.getSubscription(rec.email) : undefined;
          const plan = sub && ["active", "trialing"].includes(sub.status) ? planOf(sub.plan) : undefined;
          return plan?.clipsPerEpisode;
        })(),
      },
    });
  });

  /**
   * A URL the worker PUTs a finished clip straight to.
   *
   * Clips used to be POSTed through this function, which caps request bodies
   * at 4.5MB. A 72-second vertical with a stacked layout and burned-in
   * captions is bigger than that, so the whole job — download, transcribe,
   * pick, nine renders — completed and then threw the work away on the last
   * step with FUNCTION_PAYLOAD_TOO_LARGE.
   *
   * The worker still holds only its token: it asks for a signed URL and the
   * bytes go to storage without passing through us.
   */
  app.post("/api/agent/clip-files/upload-url", requireAgent, async (req, res) => {
    const safe = String(req.body?.name ?? "clip.mp4").replace(/[^a-zA-Z0-9._-]/g, "_").slice(-90);
    const key = `clips/${Date.now()}-${crypto.randomBytes(5).toString("hex")}-${safe}`;
    try {
      res.json(await signedAssetUpload(key));
    } catch (err) {
      console.error("Could not sign a clip upload:", err);
      res.status(502).json({ message: "Couldn't start the upload." });
    }
  });

  /** One rendered clip, uploaded straight into the asset bucket. */
  app.post(
    "/api/agent/clip-files",
    requireAgent,
    (req, res, next) => {
      assetUpload.single("file")(req, res, (err: any) => {
        if (err) {
          res.status(400).json({ message: err.message || "Couldn't accept that file." });
          return;
        }
        next();
      });
    },
    async (req, res) => {
      if (!req.file) {
        res.status(400).json({ message: "Attach a file." });
        return;
      }
      const safe = String(req.body?.name ?? req.file.originalname).replace(/[^a-zA-Z0-9._-]/g, "_").slice(-90);
      const key = `clips/${Date.now()}-${crypto.randomBytes(5).toString("hex")}-${safe}`;
      try {
        const url = await uploadShowAsset(key, req.file.buffer, req.file.mimetype || "video/mp4");
        res.status(201).json({ url });
      } catch (err) {
        console.error("Clip upload failed:", err);
        res.status(502).json({ message: "Upload failed." });
      }
    },
  );

  /** The worker is done: here are the clips, in order. */
  /** The moments a run picked, kept so a restarted worker can carry on with the same ones. */
  app.post("/api/agent/clip-jobs/:id/plan", requireAgent, async (req, res) => {
    const id = Number(req.params.id);
    const moments = Array.isArray(req.body?.moments) ? req.body.moments.slice(0, 20) : [];
    await storage.setSetting(`clip-plan:${id}`, JSON.stringify(moments)).catch(() => {});
    res.json({ ok: true });
  });

  // One clip, the moment it's finished, so the podcaster sees it while the rest are cut.
  // A run's first clip replaces an earlier run's set (a re-clip); Generate more only ever adds.
  app.post("/api/agent/clip-jobs/:id/clip", requireAgent, async (req, res) => {
    const rec = await storage.getRecording(Number(req.params.id));
    if (!rec) return res.status(404).json({ message: "No such recording." });
    const parsed = clipResultSchema.safeParse(req.body?.clip);
    if (!parsed.success || parsed.data.endSec <= parsed.data.startSec) return res.status(400).json({ message: "Not a clip." });
    // Its words spelled the show's way (its spelling list): title, caption, why it was picked, what's said.
    const fx = await fixesForRecording(rec);
    const sp = (t: string) => (fx.length ? swapAll(t, fx).text : t);
    const c = { ...parsed.data, title: sp(parsed.data.title), caption: sp(parsed.data.caption), reason: sp(parsed.data.reason), transcript: sp(parsed.data.transcript) };
    const row = {
      eventId: rec.eventId, signupId: rec.signupId ?? null, email: rec.email,
      title: c.title, caption: await withCredits(c.caption, rec.id), reason: c.reason, startSec: c.startSec, endSec: c.endSec, transcript: c.transcript,
      url: c.url, verticalUrl: c.verticalUrl, squareUrl: c.squareUrl, subtitlesUrl: c.subtitlesUrl, markSec: c.markSec ?? -1,
      sourceAssetId: 0, cutAssetId: 0, subtitle: await showNameFor(rec),
    };
    const opts = parseClipOptions(rec.clipOptions);
    let prog: Record<string, unknown> = {};
    try { prog = rec.clipProgress ? JSON.parse(rec.clipProgress) : {}; } catch { prog = {}; }
    const streamed = Number(prog.streamed) || 0;
    if (!opts.more && streamed === 0) await storage.replaceClips(rec.id, [row]);
    else {
      const have = new Set((await storage.listClips(rec.id)).map((x) => `${x.startSec}-${x.endSec}`));
      if (!have.has(`${row.startSec}-${row.endSec}`)) await storage.appendClips(rec.id, [row]);
    }
    await storage.setClipProgress(rec.id, JSON.stringify({ ...prog, streamed: streamed + 1, at: new Date().toISOString() }));
    await storage.touchClipClaim(rec.id);
    res.json({ ok: true });
  });

  app.post("/api/agent/clip-jobs/:id/done", requireAgent, async (req, res) => {
    const rec = await storage.getRecording(Number(req.params.id));
    if (!rec) {
      res.status(404).json({ message: "No such recording." });
      return;
    }
    const parsed = z.array(clipResultSchema).max(20).safeParse(req.body?.clips ?? []);
    if (!parsed.success) {
      res.status(400).json({ message: fromError(parsed.error).toString() });
      return;
    }
    const show = await showNameFor(rec);
    // CC BY music played in this recording: its credit goes on every clip's caption (plain text).
    const credit = await withCredits("", rec.id);
    const fx = await fixesForRecording(rec);
    const sp = (t: string) => (fx.length ? swapAll(t, fx).text : t);
    const rows = parsed.data
      .filter((c) => c.endSec > c.startSec)
      .map((c) => ({ ...c, title: sp(c.title), caption: sp(c.caption), reason: sp(c.reason), transcript: sp(c.transcript) }))
      .map((c) => ({
        eventId: rec.eventId,
        signupId: rec.signupId ?? null,
        email: rec.email,
        title: c.title,
        caption: credit && !c.caption.includes(credit) ? `${c.caption.trim()}${c.caption.trim() ? "\n\n" : ""}${credit}` : c.caption,
        reason: c.reason,
        startSec: c.startSec,
        endSec: c.endSec,
        transcript: c.transcript,
        url: c.url,
        verticalUrl: c.verticalUrl,
        squareUrl: c.squareUrl,
        subtitlesUrl: c.subtitlesUrl,
        markSec: c.markSec ?? -1,
        sourceAssetId: 0,
        cutAssetId: 0,
        subtitle: show,
      }));
    // "Generate more" adds to the clips already made; a first run is the set.
    const opts = parseClipOptions(rec.clipOptions);
    // A worker that sent each clip as it finished: only what didn't arrive then is added now.
    if (req.body?.streamed === true) {
      const have = new Set((await storage.listClips(rec.id)).map((c) => `${c.startSec}-${c.endSec}`));
      const missing = rows.filter((r) => !have.has(`${r.startSec}-${r.endSec}`));
      if (missing.length) await storage.appendClips(rec.id, missing);
    }
    if (opts.more) {
      if (req.body?.streamed !== true) await storage.appendClips(rec.id, rows);
      const { more: _done, ...rest } = opts;
      await storage.setClipOptions(rec.id, JSON.stringify(rest));
      // Music already on the others goes on the new ones too.
      const mix = parseMusicMix(rec.musicMix);
      if (mix?.status === "done") await storage.setMusicMix(rec.id, JSON.stringify({ ...mix, status: "queued", at: new Date().toISOString() }));
    }
    const saved = opts.more || req.body?.streamed === true ? await storage.listClips(rec.id) : await storage.replaceClips(rec.id, rows);
    await storage.setClipStatus(rec.id, "done", "");
    try {
      const prev = rec.clipProgress ? JSON.parse(rec.clipProgress) : {};
      await storage.setClipProgress(rec.id, JSON.stringify({ ...prev, stage: "done", pct: 100, finished: saved.length, at: new Date().toISOString() }));
    } catch { /* progress is decoration */ }
    res.json({ saved: saved.length });
    // A sent-in recording we brought in (18 Dec 2026): no push to the podcaster.
    if (rec.email && saved.length && !(await storage.getSetting(`quietrec:${rec.id}`).catch(() => ""))) {
      const title = rec.title || "your episode";
      pushAfter(rec.email, { title: opts.more ? "Your new clips are ready" : "Your clips are ready", body: `${saved.length} clips from ${title}, ready to post.`, url: `/host/dashboard/postify?rec=${rec.id}`, tag: `clips-${rec.id}` });
    }
  });

  /**
   * The cleaned episode. Full episodes are hundreds of MB — too big for the
   * asset bucket the clips use — so they go to R2, private, and are handed
   * out as fresh signed links.
   */
  app.post("/api/agent/clean-files/upload-url", requireAgent, async (req, res) => {
    const safe = String(req.body?.name ?? "clean.mp4").replace(/[^a-zA-Z0-9._-]/g, "_").slice(-90);
    const key = `clean/${Date.now()}-${crypto.randomBytes(5).toString("hex")}-${safe}`;
    try {
      // readUrl: for a file somebody else fetches next (a clip's source cut, for Creatomate).
      res.json({ uploadUrl: signedRecordingUpload(key, 6 * 3600), storageKey: key, readUrl: await signedRecordingUrl(key, 6 * 3600) });
    } catch (err) {
      console.error("Could not sign a clean-episode upload:", err);
      res.status(502).json({ message: "Couldn't start the upload." });
    }
  });

  app.post("/api/agent/clip-jobs/:id/clean", requireAgent, async (req, res) => {
    const rec = await storage.getRecording(Number(req.params.id));
    if (!rec) return res.status(404).json({ message: "No such recording." });
    const b = req.body ?? {};
    const status = ["running", "done", "failed"].includes(b.status) ? b.status : null;
    if (!status) return res.status(400).json({ message: "Unknown status." });
    const key = (v: unknown) => (typeof v === "string" && /^clean\/[\w.-]+$/.test(v) ? v : undefined);
    const n = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : undefined);
    const out: CleanResult = {
      status,
      audioKey: key(b.audioKey),
      videoKey: key(b.videoKey),
      fillers: n(b.fillers),
      falseStarts: n(b.falseStarts),
      pauses: n(b.pauses),
      removedSec: n(b.removedSec),
      durationSec: n(b.durationSec),
      keeps: Array.isArray(b.keeps) ? (b.keeps as unknown[]).filter((k): k is [number, number] => Array.isArray(k) && k.length === 2 && k.every((x) => Number.isFinite(Number(x)))).slice(0, 5000).map(([a, z]) => [Number(a), Number(z)] as [number, number]) : undefined,
      error: b.error ? String(b.error).slice(0, 300) : undefined,
      at: new Date().toISOString(),
    };
    // Stopped by us meanwhile: no state, no copy, no notice (cleanStop.ts).
    if (!(await saveCleanReport(rec, (was) => afterReport(parseClean(was), out, b.start === true)))) return res.json({ ok: true, stopped: true });
    // The clean episode goes straight into the Library, as its own recording
    // beside the original (which is never touched). Pōstify is for clips.
    if (status === "done" && out.videoKey && rec.email) {
      await storage.saveCleanCopy(rec, out.videoKey, Math.max(0, (out.durationSec ?? rec.durationSec) - (out.removedSec ?? 0))).catch((err) => console.error("Couldn't file the clean episode:", err));
    }
    res.json({ ok: true });
    if (status === "done" && out.videoKey && rec.email) {
      const cut = Math.round((out.removedSec ?? 0) / 60);
      pushAfter(rec.email, { title: "Your clean episode is ready", body: `${rec.title || "Your episode"}${cut ? `, ${cut} minute${cut === 1 ? "" : "s"} shorter` : ""}. It's in your Library.`, url: "/host/dashboard/recordings", tag: `clean-${rec.id}` });
    }
  });

  /** "Still on it", every minute while a worker has a clean episode in hand. */
  app.post("/api/agent/clip-jobs/:id/clean/beat", requireAgent, async (req, res) => {
    await beatClean(Number(req.params.id), Math.max(0, Math.min(100, Math.round(Number(req.body?.pct) || 0))));
    res.json({ ok: true });
  });

  /** The worker is stopping with a clean episode in hand: queue it again, or fail it when it has been cut off too often. */
  app.post("/api/agent/clip-jobs/:id/clean/stop", requireAgent, async (req, res) => {
    const rec = await storage.getRecording(Number(req.params.id));
    if (!rec) return res.status(404).json({ message: "No such recording." });
    let next: ReturnType<typeof afterStop> = null;
    const kept = await saveCleanReport(rec, (was) => (next = afterStop(parseClean(was), req.body?.counted === true)));
    if (!kept) return res.json({ ok: true, stopped: true });
    res.json({ ok: true, status: (next as ReturnType<typeof afterStop>)?.status ?? null });
  });

  /** Keep the clean episode: saved as its own recording next to the original. */
  app.post("/api/host/recordings/:id/clean/save", requireHostSession, async (req, res) => {
    const email = (getSessionEmail(req) ?? "").trim().toLowerCase();
    const rec = await storage.getRecording(Number(req.params.id));
    if (!rec || rec.email.trim().toLowerCase() !== email) return res.status(404).json({ message: "Not found" });
    let c: CleanResult | null = null;
    try { c = rec.clean ? JSON.parse(rec.clean) : null; } catch { c = null; }
    if (!c?.videoKey) return res.status(409).json({ message: "The clean video isn't ready yet." });
    const copy = await storage.saveCleanCopy(rec, c.videoKey, Math.max(0, (c.durationSec ?? rec.durationSec) - (c.removedSec ?? 0)));
    res.json({ id: copy.id });
  });

  /** A podcaster's cleaned episode: audio or video, as a fresh private link. */
  app.get("/api/host/recordings/:id/clean/:kind", requireHostSession, async (req, res) => {
    const email = (getSessionEmail(req) ?? "").trim().toLowerCase();
    const rec = await storage.getRecording(Number(req.params.id));
    if (!rec || rec.email.trim().toLowerCase() !== email) return res.status(404).json({ message: "Not found" });
    let c: CleanResult | null = null;
    try { c = rec.clean ? JSON.parse(rec.clean) : null; } catch { c = null; }
    const k = req.params.kind === "audio" ? c?.audioKey : req.params.kind === "video" ? c?.videoKey : undefined;
    if (!k) return res.status(404).json({ message: "Not ready yet." });
    res.redirect(302, await signedRecordingUrl(k, 3600));
  });

  /** Where a running job has got to: the processing screen reads it, and it keeps the claim alive. */
  // The worker's "still on it" (every minute while it holds a job), so a long
  // wait on Creatomate never looks like a dead worker to the stale-claim rule.
  /** An upload saved with no length (the browser's check timed out): the worker measured it. Only fills a zero. */
  app.post("/api/agent/clip-jobs/:id/duration", requireAgent, async (req, res) => {
    const sec = Number(req.body?.durationSec);
    if (!Number.isFinite(sec) || sec <= 0 || sec > 24 * 3600) return res.status(400).json({ message: "No length." });
    await storage.setRecordingDuration(Number(req.params.id), sec);
    res.json({ ok: true });
  });

  /**
   * How silent each recording is (PM for Andrew, 10 Dec: the Library banner must never feature a silent one, like Frank's
   * 10 Dec Radio show). The worker asks for a few unmeasured Ready recordings, newest first, from the last 45 days. One it
   * couldn't measure isn't offered again for a day, and its value stays null.
   */
  app.post("/api/agent/levels/claim", requireAgent, async (_req, res) => {
    const since = new Date(Date.now() - 45 * 864e5).toISOString();
    const found = await db.execute(sql`select id, url, duration_sec from recordings where status = 'Ready' and silent_share is null and url <> '' and started_at >= ${since} order by id desc limit 12`);
    const rows = ((found as { rows?: unknown[] }).rows ?? (found as unknown[])) as { id: number; url: string; duration_sec: number | null }[];
    const tried = JSON.parse((await storage.getSetting("levels:tried").catch(() => "")) || "{}") as Record<string, number>;
    const dayAgo = Date.now() - 864e5;
    const pick = rows.filter((r) => !(tried[r.id] > dayAgo)).slice(0, 2);
    if (!pick.length) return res.json({ jobs: [] });
    for (const r of pick) tried[r.id] = Date.now();
    const kept = Object.fromEntries(Object.entries(tried).filter(([, t]) => t > dayAgo));
    await storage.setSetting("levels:tried", JSON.stringify(kept));
    res.json({ jobs: await Promise.all(pick.map(async (r) => ({ id: r.id, durationSec: Number(r.duration_sec) || 0, url: await signedRecordingUrl(r.url, 3600) }))) });
  });

  app.post("/api/agent/levels/:id", requireAgent, async (req, res) => {
    const share = Number(req.body?.silentShare);
    if (!Number.isFinite(share) || share < 0 || share > 1) return res.status(400).json({ message: "A share from 0 to 1." });
    await db.execute(sql`update recordings set silent_share = ${Math.round(share * 1000) / 1000} where id = ${Number(req.params.id)}`);
    res.json({ ok: true });
  });

  app.post("/api/agent/clip-jobs/:id/heartbeat", requireAgent, async (req, res) => {
    await storage.touchClipClaim(Number(req.params.id));
    res.json({ ok: true });
  });

  // The transcript the worker made, kept so the next run (Generate more, Suggest edits) needn't make it again.
  app.post("/api/agent/clip-jobs/:id/transcript", requireAgent, async (req, res) => {
    const lines = (Array.isArray(req.body?.lines) ? req.body.lines : []).slice(0, 20000)
      .map((l: { startSec?: unknown; endSec?: unknown; speaker?: unknown; text?: unknown }) => [Number(l?.startSec) || 0, Number(l?.endSec) || 0, String(l?.speaker ?? "").slice(0, 60), String(l?.text ?? "").slice(0, 2000)]);
    if (!lines.length) return res.json({ ok: true, saved: 0 });
    // Spelled the show's way (its spelling list), the first time it's kept.
    const fixes = await fixesForRecording(await storage.getRecording(Number(req.params.id)));
    await storage.setTranscriptJson(Number(req.params.id), JSON.stringify(fixLines(lines as [number, number, string, string][], fixes).lines));
    res.json({ ok: true, saved: lines.length });
  });

  app.post("/api/agent/clip-jobs/:id/progress", requireAgent, async (req, res) => {
    const id = Number(req.params.id);
    const b = req.body ?? {};
    const stage = CLIP_STAGES.includes(b.stage) ? b.stage : null;
    if (!stage) return res.status(400).json({ message: "Unknown stage." });
    const p: ClipProgress = {
      stage,
      pct: Number.isFinite(Number(b.pct)) ? Math.max(0, Math.min(100, Math.round(Number(b.pct)))) : undefined,
      detail: b.detail ? String(b.detail).slice(0, 200) : undefined,
      words: Number.isFinite(Number(b.words)) ? Number(b.words) : undefined,
      transcriptSource: b.transcriptSource ? String(b.transcriptSource).slice(0, 40) : undefined,
      moments: Array.isArray(b.moments)
        ? b.moments.slice(0, 12).map((m: any) => ({ title: String(m?.title ?? "").slice(0, 120), startSec: Number(m?.startSec) || 0, endSec: Number(m?.endSec) || 0 }))
        : undefined,
      finished: Number.isFinite(Number(b.finished)) ? Number(b.finished) : undefined,
      at: new Date().toISOString(),
    };
    // Carry forward what earlier stages learned, so the screen never forgets the transcript once it's rendering.
    const rec = await storage.getRecording(id);
    if (!rec) return res.status(404).json({ message: "No such recording." });
    let prev: Partial<ClipProgress> = {};
    try { prev = rec.clipProgress ? JSON.parse(rec.clipProgress) : {}; } catch { /* start fresh */ }
    // A new run (the last one finished) starts clean: no clips or moments carried over from before.
    if (prev.stage === "done") prev = { words: prev.words, transcriptSource: prev.transcriptSource };
    const now = p.at;
    const timing = { startedAt: prev.startedAt ?? now, renderAt: stage === "render" && prev.stage !== "render" ? now : prev.renderAt };
    const merged = { ...prev, ...Object.fromEntries(Object.entries(p).filter(([, v]) => v !== undefined)), ...timing };
    await storage.setClipProgress(id, JSON.stringify(merged));
    await storage.touchClipClaim(id);
    res.json({ ok: true });
  });

  app.post("/api/agent/clip-jobs/:id/failed", requireAgent, async (req, res) => {
    const rec = await storage.getRecording(Number(req.params.id));
    if (!rec) {
      res.status(404).json({ message: "No such recording." });
      return;
    }
    // A worker that is being shut down hands the job back rather than failing
    // it. Ctrl-C used to leave the recording marked running with nobody on it,
    // and the only way back was the stale-claim timeout — so stopping the
    // worker to change something cost an hour before it could try again.
    if (req.body?.requeue) {
      // Held by a producer meanwhile: it stays held, not back in the queue.
      if (rec.clipStatus !== "running") { res.json({ ok: true, held: true }); return; }
      // Handed back by a stopping worker: the next one carries on where this left off.
      await storage.setSetting(`clip-resume:${rec.id}`, new Date().toISOString()).catch(() => {});
      await storage.setClipStatus(rec.id, "queued", "");
      res.json({ ok: true, requeued: true });
      return;
    }
    const raw = String(req.body?.error ?? "");
    // Nothing said in it (a demo over music, a silent screen share): nothing
    // for Pōstify to pick from, and nothing that trying again would change.
    const silent = /no transcript/i.test(raw);
    await storage.setClipStatus(rec.id, "failed", (silent ? "There's no talking in this recording, so there's nothing to clip. Your credits for it are back." : raw).slice(0, 500));
    res.json({ ok: true });
    // Credits back for an episode that couldn't be made, once.
    if (silent) {
      const charge = await storage.tokenRowByRef(`episode:${rec.id}`);
      const back = charge ? -charge.delta + (charge.overage || 0) : 0;
      if (charge && back > 0 && !(await storage.hasTokenRef(`refund:episode:${rec.id}`))) {
        await storage.addTokens({ email: charge.email, delta: back, reason: `Refund: ${rec.title || "episode"} had no talking`, ref: `refund:episode:${rec.id}` }).catch((e) => console.error("Refund failed:", (e as Error).message));
      }
    }
  });

  /** A podcaster's own clips, newest first. */
  // Each clip comes back with the picture picked for it (clipPictures.ts, 23 Dec).
  async function hostClips(email: string) {
    const rows = await storage.listClipsByEmail(email);
    // Clips made before the subtitle was stored: say what their band shows.
    const shows = new Map<number, string>();
    for (const c of rows) {
      if (c.subtitle || shows.has(c.recordingId)) continue;
      const rec = await storage.getRecording(c.recordingId);
      shows.set(c.recordingId, rec ? await showNameFor(rec) : "");
    }
    return withPictures(rows.map((c) => (c.subtitle ? c : { ...c, subtitle: shows.get(c.recordingId) ?? "" })));
  }
  app.get("/api/host/clips",requireHostSession, async (req, res) => {
    noStore(res);
    const all = await hostClips((req as any).hostEmail as string);
    const folder = req.query.folder !== undefined ? Number(req.query.folder) || 0 : undefined;
    res.json(folder === undefined ? all : all.filter((c) => c.folderId === folder));
  });

  /** File a clip in a Library folder, or take it out (folderId 0 or null). */
  app.post("/api/host/clips/:id/folder", requireHostSession, async (req, res) => {
    const email = ((req as any).hostEmail as string).trim().toLowerCase();
    const clip = await storage.getClip(Number(req.params.id));
    if (!clip || clip.email.trim().toLowerCase() !== email) return res.status(404).json({ message: "No such clip." });
    const folderId = Number(req.body?.folderId) || 0;
    if (folderId && !(await storage.listFolders(email)).some((f) => f.id === folderId)) return res.status(404).json({ message: "No such folder." });
    await storage.updateClip(clip.id, { folderId });
    res.json({ ok: true, folderId });
  });

  /** "Edit text": a new title and subtitle for one clip. The clipper remakes its three shapes. */
  app.post("/api/host/clips/:id/text", requireHostSession, async (req, res) => {
    const email = ((req as any).hostEmail as string).trim().toLowerCase();
    const clip = await storage.getClip(Number(req.params.id));
    if (!clip || clip.email.trim().toLowerCase() !== email) return res.status(404).json({ message: "No such clip." });
    if (clip.editStatus === "queued" || clip.editStatus === "running") return res.status(409).json({ message: "That clip is already being updated." });
    const title = String(req.body?.title ?? clip.title).replace(/\s+/g, " ").trim().slice(0, 90);
    const subtitle = String(req.body?.subtitle ?? clip.subtitle).replace(/\s+/g, " ").trim().slice(0, 70);
    if (!title) return res.status(400).json({ message: "A clip needs a title." });
    // Trim: new in and out points in the episode (the remake cuts from there).
    const times: { startSec?: number; endSec?: number } = {};
    if (req.body?.startSec !== undefined || req.body?.endSec !== undefined) {
      // Whole seconds: start_sec and end_sec are integer columns (a 3.9 here failed the update).
      const startSec = Math.max(0, Math.round(Number(req.body.startSec ?? clip.startSec)));
      const endSec = Math.round(Number(req.body.endSec ?? clip.endSec));
      if (!(endSec - startSec >= 5)) return res.status(400).json({ message: "A clip needs at least 5 seconds." });
      if (endSec - startSec > 180) return res.status(400).json({ message: "Clips are 3 minutes at most." });
      Object.assign(times, { startSec, endSec });
    }
    // Captions: bigger or smaller (0.6–1.8 × the usual) and where they sit (the middle of them, as a fraction of the height; null = the usual place).
    const style: { captionStyle?: string } = {};
    if (req.body?.captionStyle && typeof req.body.captionStyle === "object") {
      const scale = Math.min(1.8, Math.max(0.6, Number(req.body.captionStyle.scale) || 1));
      const p = req.body.captionStyle.pos;
      const pos = p === null || p === undefined || p === "" ? null : Math.min(0.95, Math.max(0.05, Number(p)));
      style.captionStyle = scale === 1 && pos === null ? "" : JSON.stringify({ scale: Math.round(scale * 100) / 100, pos: pos === null ? null : Math.round(pos * 1000) / 1000 });
    }
    // The words to post with it (the saved caption "Copy the caption", the new-post box, Fill my week and the clip's public page all read this).
    // It isn't in the video, so changing only it saves at once and the clip isn't remade (19 Dec 2026: Riccoh's wrong name kept coming back from here).
    const hasCaption = typeof req.body?.caption === "string";
    const caption = hasCaption ? String(req.body.caption).replace(/\r\n/g, "\n").trim().slice(0, 2200) : clip.caption;
    // Who's in the picture of a two-person clip: both of them, or one up close. Kept on the clip, so later remakes keep it.
    const look: { editLayout?: string } = {};
    if (req.body?.view !== undefined) {
      if (!isClipView(req.body.view)) return res.status(400).json({ message: "Pick both people or one person." });
      const now = (await viewsOf([clip])).get(clip.id);
      if (!now) return res.status(400).json({ message: "We only found one person in this clip." });
      if (req.body.view !== now) look.editLayout = layoutForView(req.body.view, parseClipOptions((await storage.getRecording(clip.recordingId))?.clipOptions).layout);
    }
    const videoChanged = title !== clip.title || subtitle !== clip.subtitle
      || (times.startSec !== undefined && (times.startSec !== clip.startSec || times.endSec !== clip.endSec))
      || (style.captionStyle !== undefined && style.captionStyle !== clip.captionStyle)
      || look.editLayout !== undefined
      // The last remake failed: what they chose is saved but isn't in the video yet, so Update clip tries again.
      || clip.editStatus === "failed";
    if (hasCaption && !videoChanged) {
      res.json(caption === clip.caption ? clip : await storage.updateClip(clip.id, { caption }));
      return;
    }
    const row = await storage.updateClip(clip.id, { ...times, ...style, ...look, ...(hasCaption ? { caption } : {}), editTitle: title, editSubtitle: subtitle, editStatus: "queued", editError: "", editAt: new Date().toISOString() });
    res.json(row);
  });

  // The Edit clip window's one save, and the thumbnail we pick for a clip (Andrew, 23 Dec 2026).
  registerClipEdit(app, requireHostSession, { showName: showNameFor });
  registerClipThumbs(app, requireAgent, requireAdmin, { showName: showNameFor });

  /** Three better titles for a clip, from what's said in it: short, specific, never bait. */
  app.post("/api/host/clips/:id/suggest-title", requireHostSession, async (req, res) => {
    const email = ((req as any).hostEmail as string).trim().toLowerCase();
    const clip = await storage.getClip(Number(req.params.id));
    if (!clip || clip.email.trim().toLowerCase() !== email) return res.status(404).json({ message: "No such clip." });
    const words = clip.transcript.replace(/\s+/g, " ").trim().slice(0, 4000);
    if (words.split(" ").length < 8) return res.status(400).json({ message: "There's not enough said in this clip to title it." });
    try {
      const out = await new Anthropic().messages.create({
        model: "claude-sonnet-5",
        max_tokens: 300,
        system: "You title short video clips from military and veteran podcasts. Each title is 4 to 7 words, says what happens or the claim made, reads cleanly on a phone, and would make someone stop scrolling without being bait. Never turn someone's service, injury or loss into a hook. No quotation marks, no emoji, no hashtags, no trailing punctuation. Use only what is said.",
        messages: [{ role: "user", content: `${clip.subtitle ? `Show: ${clip.subtitle}\n` : ""}What's said in the clip:\n${words}\n\nGive three different titles, one per line, nothing else.` }],
      });
      const text = out.content.filter((c) => c.type === "text").map((c) => (c as { text: string }).text).join("\n");
      const titles = text.split("\n").map((t) => t.replace(/^\s*(\d+[.)]|[-*•])\s*/, "").replace(/^["'“]|["'”]$/g, "").trim()).filter((t) => t && t.length <= 90).slice(0, 3);
      if (!titles.length) throw new Error("no titles");
      res.json({ titles });
    } catch (err) {
      console.error("Clip title suggestion failed:", (err as Error).message);
      res.status(502).json({ message: "Couldn't think of one just now. Try again in a moment." });
    }
  });

  /**
   * A clip they marked themselves in the Viewer: in and out points on the
   * original or the clean episode, a title, the shapes. Made like an Edit
   * text remake (animated captions, Creatomate); 1 credit per shape.
   */
  app.post("/api/host/recordings/:id/clips", requireHostSession, async (req, res) => {
    const email = (getSessionEmail(req) ?? "").trim().toLowerCase();
    const rec = await storage.getRecording(Number(req.params.id));
    if (!rec || rec.email.trim().toLowerCase() !== email || rec.status !== "Ready") return res.status(404).json({ message: "No such recording." });
    const b = req.body ?? {};
    const startSec = Math.max(0, Math.floor(Number(b.startSec) || 0));
    const endSec = Math.ceil(Number(b.endSec) || 0);
    if (endSec - startSec < 5) return res.status(400).json({ message: "A clip needs at least 5 seconds." });
    if (endSec - startSec > 180) return res.status(400).json({ message: "Clips are 3 minutes at most: that's the longest YouTube Shorts and Instagram Reels allow. Use Edit episode for a longer piece." });
    const title = String(b.title ?? "").replace(/\s+/g, " ").trim().slice(0, 90);
    if (!title) return res.status(400).json({ message: "Give the clip a title." });
    const source = b.source === "clean" ? "clean" : "";
    const formats = parseClipOptions({ formats: b.formats, captions: "animated" }).formats;
    // The layout picked on Make clip; "auto" or nothing = the recording's own. A Radio show's stack stays the Radio stack, as on Make clips.
    let layout = ["stacked", "side", "single"].includes(b.layout) ? String(b.layout) : "";
    if (layout === "stacked" && parseClipOptions(rec.clipOptions).layout === "radio") layout = "radio";
    const allowance = await postifyAllowance(email);
    const show = await showNameFor(rec);
    const clip = await storage.addClip({
      recordingId: rec.id, eventId: rec.eventId, signupId: rec.signupId ?? null, email: rec.email,
      title, subtitle: show, reason: "Marked by you in the Viewer", startSec, endSec,
      source, editTitle: title, editSubtitle: show, editShapes: formats.join(","), editLayout: layout, editStatus: "", editAt: new Date().toISOString(),
    });
    let paid;
    try {
      paid = await chargeCredits(email, allowance, formats.length, `clip:${clip.id}`, `Clip: ${title}`);
    } catch (err: any) {
      console.error("Charging a marked clip failed:", err?.message);
      paid = "error" as const;
    }
    if (paid !== "free" && paid !== "paid") {
      await storage.deleteClip(clip.id);
      return res.status(402).json({ message: paid === "limit" ? OVER_LIMIT : paid === "no" ? "This needs credits. Pick a plan on the Pōstify page." : "We couldn't record the credits just now. Try again in a moment." });
    }
    // Queued only once it's paid for, so the worker never starts one that isn't.
    res.status(201).json(await storage.updateClip(clip.id, { editStatus: "queued", editAt: new Date().toISOString() }));
  });

  /**
   * Delete from the Library. Uploads and Pōstify's own copies (clean,
   * edited) only: a studio session is the event's recording too, so it stays.
   * An upload's file goes with it, and so do its clean and edited copies;
   * a clean copy alone: its file is also the clean episode Pōstify offers
   * on the original, so only the Library entry goes.
   */
  app.delete("/api/host/recordings/:id", requireHostSession, async (req, res) => {
    const email = (getSessionEmail(req) ?? "").trim().toLowerCase();
    const rec = await storage.getRecording(Number(req.params.id));
    if (!rec || rec.email.trim().toLowerCase() !== email) return res.status(404).json({ message: "No such recording." });
    // An upload or a Zoom import: our copy of their file (the Zoom original stays in Zoom).
    // Or recorded in their own Room: no event, no studio, theirs alone.
    const upload = rec.egressId.startsWith("UPLOAD_") || rec.egressId.startsWith("ZOOM_") || rec.egressId.startsWith("LINK_") || (rec.eventId === 0 && rec.studioId === 0);
    // A test episode we staged into someone's Library: theirs to remove; its file may be shared, so it stays.
    const staged = rec.egressId.startsWith("STAGED_");
    if (rec.clipStatus === "queued" || rec.clipStatus === "running") return res.status(409).json({ message: "Pōstify is still working on this one." });
    if (rec.status === "Recording") return res.status(409).json({ message: "It's still recording. Stop the recording first." });
    // A studio or event session (Andrew, 24 Nov: "Please add a delete option"): the row is the event's too (Radio
    // replays, Admin, the event's recording list), so it only leaves this person's Library. Its own clean and edited
    // copies are theirs and go to Recently deleted as usual; the event's copy and its file stay put.
    if (!upload && !staged && !rec.egressId.startsWith("CLEAN_")) {
      if (rec.libraryHidden) return res.json({ ok: true });
      const copies = (await storage.listRecordingsByEmail(rec.email)).filter((r) => new RegExp(`^CLEAN_(EDIT_)?${rec.id}(_|$)`).test(r.egressId));
      if (copies.some((r) => r.clipStatus === "queued" || r.clipStatus === "running")) return res.status(409).json({ message: "Pōstify is still working on this one." });
      const copyClips = (await Promise.all(copies.map((r) => storage.listClips(r.id)))).flat();
      await toTrash({ email, kind: "recording", label: rec.title || "A recording", rows: { recordings: copies, clips: copyClips }, unhide: [rec.id] });
      await db.execute(sql`update recordings set library_hidden = true where id = ${rec.id}`);
      for (const r of copies) await storage.deleteRecordingAndClips(r.id);
      return res.json({ ok: true, hidden: true });
    }
    // The episode goes as a whole: its clean and edited copies share its Library card.
    const copies = upload || staged ? (await storage.listRecordingsByEmail(rec.email)).filter((r) => new RegExp(`^CLEAN_(EDIT_)?${rec.id}(_|$)`).test(r.egressId)) : [];
    const all = [rec, ...copies];
    // Into Recently deleted first, clips and all; the upload's file stays until the 15 days are up.
    const theirClips = (await Promise.all(all.map((r) => storage.listClips(r.id)))).flat();
    await toTrash({ email, kind: "recording", label: rec.title || "A recording", rows: { recordings: all, clips: theirClips }, files: upload && rec.url && !/^https?:\/\//.test(rec.url) ? { r2: [rec.url] } : {} });
    for (const r of all) await storage.deleteRecordingAndClips(r.id);
    res.json({ ok: true });
  });

  /** Delete one clip. */
  app.delete("/api/host/clips/:id", requireHostSession, async (req, res) => {
    const email = (getSessionEmail(req) ?? "").trim().toLowerCase();
    const clip = await storage.getClip(Number(req.params.id));
    if (!clip || clip.email.trim().toLowerCase() !== email) return res.status(404).json({ message: "No such clip." });
    if (clip.editStatus === "running") return res.status(409).json({ message: "That clip is being made right now. Try again in a minute." });
    await toTrash({ email, kind: "clip", label: clip.title || "A clip", rows: { clips: [clip] } });
    await storage.deleteClip(clip.id);
    res.json({ ok: true });
  });

  /** The editor's work in progress, saved as they go: trim, cuts, intro and outro. */
  app.put("/api/host/recordings/:id/edit-draft", requireHostSession, async (req, res) => {
    const email = (getSessionEmail(req) ?? "").trim().toLowerCase();
    const rec = await storage.getRecording(Number(req.params.id));
    if (!rec || rec.email.trim().toLowerCase() !== email) return res.status(404).json({ message: "No such recording." });
    const b = req.body ?? {};
    const n = (v: unknown) => Math.max(0, Number(v) || 0);
    // The show's own voiced intro and outro (and a hand-made show's) are kept too: see shared/editDraft.ts.
    const voicedOn = (b.intro?.key === "voiced" || b.outro?.key === "voiced") && !!(await voicedPreset(email))?.on;
    const bookend = (v: unknown) => cleanDraftBookend(v, voicedOn);
    const draft = b.clear ? "" : JSON.stringify({
      source: b.source === "clean" ? "clean" : "original",
      trimStart: n(b.trimStart), trimEnd: n(b.trimEnd),
      cuts: (Array.isArray(b.cuts) ? b.cuts : []).slice(0, 50).map((c: unknown[]) => [n(c?.[0]), n(c?.[1])]).filter(([x, y]: number[]) => y > x),
      intro: bookend(b.intro), outro: bookend(b.outro),
      // A removed intro or outro stays removed on every device (Pōstify fills empty ends from the show otherwise).
      introOff: b.introOff === true, outroOff: b.outroOff === true,
      introT: ["fade", "black", "cut"].includes(b.introT) ? b.introT : "fade",
      outroT: ["fade", "black", "cut"].includes(b.outroT) ? b.outroT : "fade",
      music: (Array.isArray(b.music) ? b.music : []).slice(0, 10).filter((m: any) => typeof m?.key === "string" && /^[a-z0-9-]{1,40}$/.test(m.key)).map((m: any) => ({ key: m.key, name: String(m.name ?? "").slice(0, 80), from: n(m.from), to: n(m.to), level: m.level === "full" ? "full" : "under" })),
      at: new Date().toISOString(),
    });
    await storage.setEditDraft(rec.id, draft);
    res.json({ ok: true });
  });

  // ---- Guest card: a show's own card (host and this episode's guest) for the intro and outro -------------------------------
  // ---- Post-production package (17 Nov 2026) -----------------------------------------------------------------------------
  //      For an account with the package on (setting package:<email>): when a recording comes in by itself from Zoom, the clips
  //      start at once (covered by the package, no credits taken) and the edited episode is made with the guest card as the
  //      intro and outro and the show's music. The guest comes from the member's "next guest" if they set one before recording;
  //      if not, we ask them for it by email and the edit starts the moment they add it. Nothing is posted anywhere.
  const voicedPreset = async (email: string): Promise<VoicedPreset | null> => { try { const v = JSON.parse((await storage.getSetting(`voiced:${email.trim().toLowerCase()}`)) || "null"); return v && typeof v === "object" && v.bedKey && v.cardBgKey && v.voiceId ? (v as VoicedPreset) : null; } catch { return null; } };
  const packageOn = async (email: string) => { try { return !!(JSON.parse((await storage.getSetting(`package:${email.trim().toLowerCase()}`)) ?? "{}") as { on?: boolean }).on; } catch { return false; } };

  /** A show's voiced card for one episode (the host, and the guest unless it's solo), saved; returns its show-assets key. */
  async function voicedCard(email: string, preset: VoicedPreset, guestName: string, guestPhoto: Buffer | undefined): Promise<string> {
    const profile = await storage.getProfileByEmail(email);
    if (!profile?.photoUrl) throw new Error("Add your own photo to your profile first: it goes on the left of the card.");
    const hostPhoto = Buffer.from(await (await fetch(profile.photoUrl)).arrayBuffer());
    const solo = !guestName.trim() || !guestPhoto;
    const get = async (k?: string) => (k ? Buffer.from(await (await fetch(await signedRecordingUrl(k, 600))).arrayBuffer()) : undefined);
    const [background, logo] = await Promise.all([get(preset.cardBgKey), get(preset.logoKey)]);
    const card = await renderStyledCard({ background: background!, logo, hostName: preset.hostFull || profile.hostName || "Host", hostPhoto, ...(solo ? {} : { guestName, guestPhoto }), footerLeft: preset.footerLeft });
    const vkey = `show-assets/vc-${Date.now()}-${crypto.randomBytes(4).toString("hex")}.png`;
    await putRecordingObject(vkey, card, "image/png");
    return vkey;
  }

  /** The guest card for this recording, made and queued as the edit's intro and outro. */
  // guestName "" and no photo: a solo episode (7 Dec 2026), only for a show with its voiced intro; `introText` the exact words,
  // `soloCheck` when no guest was known (the worker checks the episode has none, and the recording keeps waiting for one).
  // `findGuest` (a show whose guest photo is optional, with {story} in its words): no guest known, so the worker names the
  // guest from the conversation, if there is one, and the card shows the host alone. Nothing waits for a guest or a photo.
  async function attachGuest(rec: { id: number; email: string; clean: string; url: string }, guestName: string, guestPhoto: Buffer | undefined, source: EpisodeEdit["source"] = "original", quiet = false, opts: { introText?: string; soloCheck?: boolean; findGuest?: boolean } = {}): Promise<void> {
    const email = rec.email.trim().toLowerCase();
    const profile = await storage.getProfileByEmail(email);
    if (!profile?.photoUrl) throw new Error("Add your own photo to your profile first: it goes on the left of the card.");
    const hostPhoto = Buffer.from(await (await fetch(profile.photoUrl)).arrayBuffer());
    // A show with its own voiced intro and outro (27 Nov 2026, Riccoh's Warriors' Voice): its own card, and the worker writes
    // and reads the intro for this guest over the show's music. Lands as a private Library copy they can change in Edit episode.
    const preset = await voicedPreset(email);
    const solo = !guestName.trim() || !guestPhoto;
    if (solo && !preset?.on) throw new Error("A solo episode needs the show's voiced intro; add the guest's name and photo instead.");
    if (preset?.on) {
      // The words name the guest whenever we know them; without a photo that only happens on a photo-optional show.
      const named = guestName.trim() && (guestPhoto || preset.photoOptional) ? guestName.trim() : "";
      const findGuest = !!opts.findGuest && !named && !!preset.photoOptional;
      const vkey = await voicedCard(email, preset, solo ? "" : guestName, solo ? undefined : guestPhoto);
      const ve: EpisodeEdit = {
        source, trimStart: 0, trimEnd: 0,
        introKey: vkey, introName: named ? `Voiced intro: ${named}` : findGuest ? "Voiced intro" : "Voiced intro (solo)", outroKey: preset.outroAudioKey ? vkey : undefined, outroName: preset.outroAudioKey ? `Voiced outro` : undefined,
        voiced: { preset, guestName: named, cardKey: vkey, guestPhoto: !solo, ...(opts.introText?.trim() ? { introText: opts.introText.trim() } : {}), ...(opts.soloCheck && !findGuest ? { soloCheck: true } : {}), ...(findGuest ? { findGuest: true } : {}) },
        quiet: quiet || undefined, status: "queued", at: new Date().toISOString(),
      };
      await storage.setEpisodeEdit(rec.id, JSON.stringify(ve));
      if (!opts.soloCheck || findGuest) await storage.setSetting(`pkgwait:${rec.id}`, "");
      return;
    }
    const gc = await guestCardSettings(email);
    const png = await renderGuestCard({ hostName: profile.hostName || "Host", hostPhoto, guestName, guestPhoto: guestPhoto!, footerLeft: gc.footerLeft, footerRight: gc.footerRight });
    const key = `show-assets/gc-${Date.now()}-${crypto.randomBytes(4).toString("hex")}.png`;
    await putRecordingObject(key, png, "image/png");
    const e: EpisodeEdit = {
      source, trimStart: 0, trimEnd: 0,
      introKey: key, introName: `Guest card: ${guestName}`, outroKey: key, outroName: `Guest card: ${guestName}`,
      cardMusicKey: gc.musicKey || undefined, cardSec: gc.sec, quiet: quiet || undefined, status: "queued", at: new Date().toISOString(),
    };
    await storage.setEpisodeEdit(rec.id, JSON.stringify(e));
    await storage.setSetting(`pkgwait:${rec.id}`, "");
  }

  /**
   * Their own studio, or a show they streamed in: on a Production package account it goes to post-production by itself,
   * like a Zoom recording (Andrew, 24 Nov 2026: "Yes, build it", after Riccoh's show went through by hand). Not a test,
   * not under two minutes; into the show the studio is named for. From LiveKit's callback, and from the reconcile sweep
   * (cron and Admin recheck) when that callback went missing (7 Dec 2026). startPackage runs once per recording.
   */
  /**
   * A recording someone sent us a link to, now in their Library (18 Dec 2026, PM for Andrew: "make it automatic"): on an
   * account with voiced production on, it goes to post-production by itself, like a Zoom or studio recording, quietly
   * (no push, no email). Not a test, not under two minutes, never over an edit already there; startPackage runs once per
   * recording, so marking it again starts nothing new. Says what happened, for the team's page.
   */
  async function packageSentIn(recId: number, showTitle: string): Promise<string> {
    const rec = await storage.getRecording(recId);
    if (!rec || rec.status !== "Ready") return "not ready yet, so nothing started";
    if (!(await voicedProduction(rec.email))) return "";
    if ((rec.durationSec ?? 0) < 120) return "under two minutes, so nothing started";
    if (/\btest\b/i.test(rec.title ?? "")) return "it looks like a test, so nothing started";
    if (rec.episodeEdit) return "it already has an edit, so nothing new started";
    await storage.setSetting(`quietrec:${rec.id}`, "1");
    const run = startPackage(rec, [showTitle, rec.title], { quiet: true }).catch((err) => console.error("Package start failed:", (err as Error).message));
    try { waitUntil(run); } catch { /* not on Vercel */ }
    await run;
    const after = await storage.getRecording(recId);
    return after?.episodeEdit ? "its voiced intro is being made" : "started post-production (see Slack)";
  }

  async function packageOwnStudio(recId: number): Promise<void> {
    const run = (async () => {
      const rec = await storage.getRecording(recId);
      if (!rec || rec.status !== "Ready" || !/^(personal|streams)\//.test(rec.url) || (rec.durationSec ?? 0) < 120) return;
      if (await streamInSkipsClips({ id: rec.id, durationSec: rec.durationSec ?? 0 }).catch(() => false)) return;
      const owner = rec.email.trim().toLowerCase();
      const found = rec.url.startsWith("personal/") ? await db.execute(sql`select name from personal_studios where owner_email = ${owner} limit 1`) : [];
      const studioName = String((((found as { rows?: { name?: string }[] }).rows ?? (found as { name?: string }[]))[0]?.name) ?? "");
      await startPackage(rec, [studioName, rec.title]);
    })().catch((err) => console.error("Package start failed:", (err as Error).message));
    try { waitUntil(run); } catch { /* not on Vercel */ }
    await run;
  }

  /**
   * A new recording on a package account (from Zoom, or their own studio since 24 Nov 2026): clips now, the guest card as
   * soon as there is a guest. `names` say which of their shows it's for (the studio's name; see startEpisodeFromRecording).
   */
  async function startPackage(rec: NonNullable<Awaited<ReturnType<typeof storage.getRecording>>>, names: (string | null | undefined)[] = [], opts: { quiet?: boolean } = {}): Promise<void> {
    // quiet (a sent-in recording, 18 Dec 2026): no push or email to the podcaster; the team hears in Slack instead.
    const quiet = !!opts.quiet;
    const email = rec.email.trim().toLowerCase();
    if (!(await packageOn(email)) || rec.status !== "Ready") return;
    // The package covers up to two episodes a week, up to 60 minutes each. Past that we hold it for the team to look at,
    // rather than quietly doing more (or quietly doing nothing): Slack hears about it.
    const lim = ADDONS.production;
    let used: { id: number; at: string }[] = [];
    try { used = JSON.parse((await storage.getSetting(`pkgused:${email}`)) || "[]"); } catch { used = []; }
    // Once per recording: LiveKit's callback and the reconcile sweep can both see the same one finish.
    if (used.some((u) => u.id === rec.id)) return;
    const weekAgo = Date.now() - 7 * 24 * 3600_000;
    const thisWeek = used.filter((u) => Date.parse(u.at) > weekAgo && u.id !== rec.id);
    const tooLong = rec.durationSec > (lim.maxMinutes + 5) * 60;
    if (thisWeek.length >= lim.weeklyEpisodes || tooLong) {
      await slackNote(`:hourglass: ${email}'s new recording "${rec.title || rec.id}" is past the Production package (${tooLong ? `${Math.round(rec.durationSec / 60)} minutes, over ${lim.maxMinutes}` : `already ${thisWeek.length} this week`}). It is in their Library; nothing started.`).catch(() => undefined);
      return;
    }
    used.push({ id: rec.id, at: new Date().toISOString() });
    await storage.setSetting(`pkgused:${email}`, JSON.stringify(used.slice(-20)));
    // The episode shows up in their Episodes straight away, "In post-production", at the top.
    const made = await startEpisodeFromRecording(email, { id: rec.id, title: rec.title, durationSec: rec.durationSec, url: rec.url }, names).catch((err) => { console.error("Episode from recording failed:", (err as Error).message); return "failed" as const; });
    // Two or more shows and nothing says which: the team files it (never into the oldest by guess).
    if (made === "no-show" || made === "failed") await slackNote(`:inbox_tray: ${email}'s new recording "${rec.title || rec.id}" (Library #${rec.id}) is in post-production, but ${made === "no-show" ? "we couldn't tell which of their shows it's for" : "its episode couldn't be made"}. Clips are starting; add the episode to the right show by hand.`).catch(() => undefined);
    if (rec.clipStatus === "none" || !rec.clipStatus) {
      await storage.markPostifyBeta(rec.id); // covered by the package: no credits taken
      await storage.setClipOptions(rec.id, JSON.stringify(allShapes(parseClipOptions(rec.clipOptions))));
      await storage.setClipStatus(rec.id, "queued", "");
    }
    let next: { name?: string; photoKey?: string } = {};
    // The guest who answered the invitation closest to this interview; failing that, the one set ahead as "next guest".
    // First, the guest this very recording was sent in with (Send us a recording, 18 Dec 2026).
    const sentWith = await guestForRecording(rec.id).catch(() => null);
    const invited = sentWith ? null : await takeAnsweredInvite(email, rec.startedAt, rec.id).catch(() => null);
    if (sentWith) next = sentWith;
    else if (invited) next = { name: invited.name, photoKey: invited.photoKey };
    else { try { next = JSON.parse((await storage.getSetting(`nextguest:${email}`)) ?? "{}"); } catch { next = {}; } }
    const vp = await voicedPreset(email);
    if (next.name && (next.photoKey || (vp?.on && vp.photoOptional))) {
      try {
        const photo = next.photoKey ? Buffer.from(await (await fetch(await signedRecordingUrl(next.photoKey, 600))).arrayBuffer()) : undefined;
        await attachGuest(rec, next.name, photo, "original", quiet);
        if (!invited && !sentWith) await storage.setSetting(`nextguest:${email}`, ""); // used: the next episode needs its own guest
        console.log(`Package: ${rec.id} for ${email} started with guest ${next.name}`);
        return;
      } catch (err) { console.error("Package guest card failed:", (err as Error).message); }
    }
    await storage.setSetting(`pkgwait:${rec.id}`, new Date().toISOString());
    // A photo-optional show with {story} in its words (Bounce Back, 18 Dec 2026): never held for a guest or a photo. The worker
    // names the guest from the conversation and the card shows the host alone; a photo sent later can redo the card.
    if (vp?.on && vp.photoOptional && /\{story\}/i.test(vp.introTemplate ?? "")) {
      const ok = await attachGuest(rec, "", undefined, "original", quiet, { soloCheck: true, findGuest: true }).then(() => true, (err) => { console.error("Voiced intro failed:", (err as Error).message); return false; });
      await slackNote(ok
        ? `:microphone: ${vp.show}: Library #${rec.id} ("${rec.title || rec.id}") had no guest photo, so its intro is being made with the host alone on the card. The words name the guest from the conversation. To add the guest's photo later, re-run it from Admin (guest card edit).`
        : `:warning: ${vp.show}: Library #${rec.id} ("${rec.title || rec.id}") couldn't start its voiced intro. Re-run it from Admin (guest card edit).`).catch(() => undefined);
      return;
    }
    if (vp?.on && !vp.askGuestByEmail) {
      // No guest known: maybe a solo episode (7 Dec 2026, Riccoh's #31). The worker checks; with a guest in it, the edit stops
      // and asks for them, and the recording keeps waiting (a next guest set later still starts it).
      const solo = await attachGuest(rec, "", undefined, "original", quiet, { soloCheck: true }).then(() => true, (err) => { console.error("Solo intro failed:", (err as Error).message); return false; });
      if (solo) {
        await slackNote(`:microphone: Library #${rec.id} ("${rec.title || rec.id}") had no guest named (no answered invite, no next guest), so it's making a solo voiced intro. If the episode has a guest, the edit stops and asks for them: add the guest in Admin. No email was sent.`).catch(() => undefined);
        return;
      }
      await slackNote(`:microphone: ${email}'s new recording "${rec.title || rec.id}" (Library #${rec.id}) is ready for its voiced intro, but no guest was found (no answered invite, no next guest). Add the guest in Admin, or ask the host. No email was sent.`).catch(() => undefined);
      return;
    }
    if (quiet) {
      await slackNote(`:microphone: Library #${rec.id} ("${rec.title || rec.id}") is in post-production, waiting for its guest's name and photo. Add them in Admin (guest card edit). No email was sent.`).catch(() => undefined);
      return;
    }
    const link = `${PUBLIC_ORIGIN}/host/dashboard/postify?rec=${rec.id}`;
    const subject = `Your episode is in. Who was your guest?`;
    const text = `Hi,\n\nYour recording "${rec.title || "your episode"}" is in your Library, and we've started making your clips.\n\nTo finish the edited episode, we need your guest's name and photo for the card at the start and end. Open the episode, choose Edit episode, then Guest card, and add them. It only takes a minute.\n\n${link}\n\nThe MilitaryVoices.io team\nhello@militaryvoices.ai`;
    const html = `<div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;padding:24px;color:#1a1a1a;font-size:16px;line-height:1.5"><p>Hi,</p><p>Your recording <b>${(rec.title || "your episode").replace(/</g, "&lt;")}</b> is in your Library, and we've started making your clips.</p><p>To finish the edited episode, we need <b>your guest's name and photo</b> for the card at the start and end. Open the episode, choose <b>Edit episode</b>, then <b>Guest card</b>, and add them. It only takes a minute.</p><p style="margin:16px 0"><a href="${link}" style="display:inline-block;background:#053877;color:#fff;text-decoration:none;font-weight:bold;padding:11px 20px;border-radius:8px">Open my episode</a></p><p>The MilitaryVoices.io team<br>hello@militaryvoices.ai</p></div>`;
    void sendOneOffEmail({ kind: "package-guest", to: email, subject, html, text }).catch((err) => console.error("Package guest email failed:", (err as Error).message));
  }

  /** The guest for the next episode, entered ahead of the recording (name and photo). */
  app.post("/api/host/next-guest", requireHostSession, async (req, res) => {
    const email = (getSessionEmail(req) ?? "").trim().toLowerCase();
    const guestName = String(req.body?.guestName ?? "").trim().slice(0, 60);
    const m = /^data:image\/(?:jpeg|png|webp);base64,(.+)$/i.exec(String(req.body?.photo ?? ""));
    if (!guestName || !m) return res.status(400).json({ message: "Add the guest's name and photo." });
    const body = Buffer.from(m[1], "base64");
    if (body.length > 6 * 1024 * 1024) return res.status(413).json({ message: "That photo is too big. Try a smaller one." });
    const photoKey = `show-assets/ng-${Date.now()}-${crypto.randomBytes(4).toString("hex")}.jpg`;
    await putRecordingObject(photoKey, body, "image/jpeg");
    await storage.setSetting(`nextguest:${email}`, JSON.stringify({ name: guestName, photoKey }));
    // An episode already waiting for its guest starts now.
    // From Zoom or their studio (or a show they streamed in): whichever is waiting for its guest.
    let waiting: Awaited<ReturnType<typeof storage.listRecordingsByEmail>>[number] | undefined;
    // No edit yet, or a solo check that found a guest (7 Dec 2026).
    const open = (ee: string) => { if (!ee) return true; try { const x = JSON.parse(ee) as EpisodeEdit; return !!x.voiced?.soloCheck && x.status === "failed"; } catch { return false; } };
    for (const r of (await storage.listRecordingsByEmail(email)).filter((r) => r.status === "Ready" && open(r.episodeEdit ?? "") && (r.egressId.startsWith("ZOOM_") || /^(personal|streams)\//.test(r.url)))) {
      if (await storage.getSetting(`pkgwait:${r.id}`)) { waiting = r; break; }
    }
    if (waiting) {
      try { await attachGuest(waiting, guestName, body); await storage.setSetting(`nextguest:${email}`, ""); return res.json({ ok: true, started: waiting.title }); } catch (err) { return res.status(409).json({ message: (err as Error).message }); }
    }
    res.json({ ok: true });
  });

  /**
   * Admin: the guest card as the intro and outro of one recording, made into a new Library copy for its owner (27 Nov 2026,
   * Andrew: "Yes, make a sample" for Riccoh). The same as the package's: their profile photo on the left, the guest on the
   * right, their card settings and music. Nothing is published or posted; the original and its draft are untouched.
   * { guestName, photo: data URL, source?: "clean" | "original" }.
   */
  app.post("/api/admin/recordings/:id/guest-card-edit", requireAdmin, async (req, res) => {
    if ((req as any).studioHost || (req as any).eventAdmin) return res.status(403).json({ message: "Admins only." });
    const rec = await storage.getRecording(Number(req.params.id));
    if (!rec || rec.status !== "Ready") return res.status(404).json({ message: "No such recording." });
    let prev: EpisodeEdit | null = null;
    try { prev = rec.episodeEdit ? JSON.parse(rec.episodeEdit) : null; } catch { prev = null; }
    if (prev && (prev.status === "queued" || prev.status === "running")) return res.status(409).json({ message: "An edit of this episode is already being made." });
    // { solo: true, introText? } (7 Dec 2026): a solo episode, the host's card alone; introText the exact words, else the worker writes them.
    const solo = req.body?.solo === true;
    const introText = typeof req.body?.introText === "string" ? req.body.introText.trim().slice(0, 600) : "";
    // Nothing given: the guest it was sent in with, if any (Send us a recording, 18 Dec 2026).
    const given = String(req.body?.guestName ?? "").trim().slice(0, 60);
    const sentWith = !solo && !given && !req.body?.photo ? await guestForRecording(rec.id).catch(() => null) : null;
    const guestName = solo ? "" : given || sentWith?.name.slice(0, 60) || "";
    if (sentWith?.photoKey) {
      const r = await fetch(await signedRecordingUrl(sentWith.photoKey, 600)).catch(() => null);
      if (r?.ok) req.body = { ...req.body, photo: `data:image/jpeg;base64,${Buffer.from(await r.arrayBuffer()).toString("base64")}` };
    }
    const m = /^data:image\/(?:jpeg|png|webp);base64,(.+)$/i.exec(String(req.body?.photo ?? ""));
    // A photo-optional show (18 Dec 2026, Bounce Back): a name with no photo is the host-alone card, and with no name
    // either the worker names the guest from the conversation. Other shows still need both.
    const vp = await voicedPreset(rec.email.trim().toLowerCase());
    const optional = !!(vp?.on && vp.photoOptional);
    if (!solo && (!guestName || !m) && !optional) return res.status(400).json({ message: "Add the guest's name and photo." });
    const findGuest = optional && !solo && !guestName;
    const source: EpisodeEdit["source"] = req.body?.source === "clean" ? "clean" : "original";
    if (source === "clean") {
      let clean: CleanResult | null = null;
      try { clean = rec.clean ? JSON.parse(rec.clean) : null; } catch { clean = null; }
      if (clean?.status !== "done" || !clean?.videoKey) return res.status(409).json({ message: "The clean episode isn't ready yet." });
    }
    try {
      await attachGuest(rec, guestName, solo || !m ? undefined : Buffer.from(m[1], "base64"), source, true, { introText, findGuest }); // for review: no push to the owner
    } catch (err) {
      return res.status(409).json({ message: (err as Error).message });
    }
    res.json({ ok: true, recordingId: rec.id, source });
  });

  /**
   * Admin (18 Dec 2026): point a finished edit back at an earlier edited copy of the same recording, e.g. after a test
   * re-run made a duplicate, so the duplicate can go without leaving the edit (and the episode's video) pointing at
   * nothing. Only one of this recording's own edited copies; nothing else in the edit changes. { resultId }.
   */
  app.post("/api/admin/recordings/:id/edit-result", requireAdmin, async (req, res) => {
    if ((req as any).studioHost || (req as any).eventAdmin) return res.status(403).json({ message: "Admins only." });
    const rec = await storage.getRecording(Number(req.params.id));
    if (!rec) return res.status(404).json({ message: "No such recording." });
    let e: EpisodeEdit | null = null;
    try { e = rec.episodeEdit ? JSON.parse(rec.episodeEdit) : null; } catch { e = null; }
    if (!e || e.status !== "done") return res.status(409).json({ message: "That recording has no finished edit." });
    if (!Number.isInteger(Number(req.body?.resultId)) || Number(req.body?.resultId) <= 0) return res.status(400).json({ message: "Give resultId: one of this recording's edited copies." });
    const target = await storage.getRecording(Number(req.body?.resultId));
    if (!target || target.status !== "Ready" || target.email.trim().toLowerCase() !== rec.email.trim().toLowerCase() || !new RegExp(`^CLEAN_EDIT_${rec.id}(_|$)`).test(target.egressId)) {
      return res.status(400).json({ message: "That isn't one of this recording's edited copies." });
    }
    const was = e.resultId ?? null;
    await storage.setEpisodeEdit(rec.id, JSON.stringify({ ...e, resultId: target.id }));
    res.json({ ok: true, recordingId: rec.id, resultId: target.id, was });
  });

  /**
   * Admin: publish every draft (with audio) in one hosted show, on its own dates (27 Nov 2026, Warriors' Voice). Sends no
   * email or push. Listen Notes and the app pings (WebSub, Podcast Index, Podping) only with listenNotes / announce true.
   * { dryRun?: boolean (default true), mode: "today" | "weekly", skipIds?: number[], listenNotes?: boolean, announce?: boolean }.
   */
  // Admin, read only: a show's episodes with status and publish time (27 Nov 2026), e.g. to check what's scheduled.
  app.get("/api/admin/hosted-shows/by-slug/:slug/episodes", requireAdmin, async (req, res) => {
    if ((req as any).studioHost || (req as any).eventAdmin) return res.status(403).json({ message: "Admins only." });
    res.setHeader("Cache-Control", "no-store");
    const out = await showEpisodesBySlug(String(req.params.slug));
    if (!out) return res.status(404).json({ message: "No such show." });
    res.json(out);
  });

  // Admin: a draft episode takes a newer Library recording of the show owner's (27 Nov 2026). Body { recordingId }. Nothing is published.
  app.post("/api/admin/hosted-episodes/:id/use-recording", requireAdmin, async (req, res) => {
    if ((req as any).studioHost || (req as any).eventAdmin) return res.status(403).json({ message: "Admins only." });
    const recordingId = Number(req.body?.recordingId);
    if (!Number.isInteger(recordingId) || recordingId <= 0) return res.status(400).json({ message: "recordingId?" });
    try { res.json(await useRecordingForDraft(Number(req.params.id), recordingId, { keepBookends: req.body?.keepBookends === true })); }
    catch (err) { res.status((err as { status?: number }).status ?? 500).json({ message: (err as Error).message }); }
  });

  // Admin: the show's YouTube podcast (2 Dec 2026). Body { playlistId: "PL…" } (blank clears it). Each episode posted to YouTube
  // from then on is added to it. Nothing is posted or changed on their channel here.
  app.post("/api/admin/hosted-shows/:id/youtube-playlist", requireAdmin, async (req, res) => {
    if ((req as any).studioHost || (req as any).eventAdmin) return res.status(403).json({ message: "Admins only." });
    const id = Number(req.params.id);
    const playlistId = String(req.body?.playlistId ?? "").trim();
    if (!Number.isSafeInteger(id) || id < 1) return res.status(404).json({ message: "No such show." });
    if (playlistId && !/^PL[\w-]{10,64}$/.test(playlistId)) return res.status(400).json({ message: "That isn't a YouTube playlist id (PL…)." });
    const row = await (await import("./hosting.js")).setShowYouTubePlaylist(id, playlistId);
    if (!row) return res.status(404).json({ message: "No such show." });
    res.json(row);
  });

  // Admin: an episode's own intro (5 Dec 2026). Body { key: "show-assets/….mp3" } (blank: the show's intro again).
  app.put("/api/admin/hosted-episodes/:id/intro", requireAdmin, async (req, res) => {
    if ((req as any).studioHost || (req as any).eventAdmin) return res.status(403).json({ message: "Admins only." });
    try { res.json(await (await import("./hosting.js")).setEpisodeIntro(Number(req.params.id), String(req.body?.key ?? "").trim())); }
    catch (err) { res.status((err as { status?: number }).status ?? 500).json({ message: (err as Error).message }); }
  });

  // Admin: an episode's own audio swapped for the team's edit of it (5 Dec 2026). Body { key: "show-assets/….mp3",
  // durationSec, sizeBytes }. The finished episode is made again; refused once the episode is out.
  // Admin: a clip re-cut by the team (6 Dec 2026; Andrew on Frank's #60 clips: "center her", "Needs cropped", "three of
  // her and three of him"). Body { startSec, endSec, title, caption, transcript, url, verticalUrl, squareUrl, subtitlesUrl }:
  // new times, words and files for one clip, rendered by us with the clipper's own look. Nothing is charged; the clip keeps
  // its owner, recording and folder.
  app.put("/api/admin/clips/:id", requireAdmin, async (req, res) => {
    if ((req as any).studioHost || (req as any).eventAdmin) return res.status(403).json({ message: "Admins only." });
    const clip = await storage.getClip(Number(req.params.id));
    if (!clip) return res.status(404).json({ message: "No such clip." });
    if (clip.editStatus === "running" || clip.editStatus === "queued") return res.status(409).json({ message: "The clipper is working on that clip. Try again in a minute." });
    const b = req.body ?? {};
    const file = (u: unknown) => typeof u === "string" && /^https:\/\/\S+$/.test(u);
    const startSec = Math.floor(Number(b.startSec)), endSec = Math.ceil(Number(b.endSec));
    const title = String(b.title ?? "").replace(/\s+/g, " ").trim().slice(0, 90);
    if (!(startSec >= 0) || !(endSec - startSec >= 5) || endSec - startSec > 180) return res.status(400).json({ message: "Times must be 5 seconds to 3 minutes apart." });
    if (!title) return res.status(400).json({ message: "Give the clip a title." });
    if (!file(b.url) || !file(b.verticalUrl) || !file(b.squareUrl)) return res.status(400).json({ message: "Send all three shapes." });
    const row = await storage.updateClip(clip.id, {
      startSec, endSec, title, editTitle: title,
      caption: String(b.caption ?? "").trim().slice(0, 2000) || clip.caption,
      transcript: String(b.transcript ?? "").trim().slice(0, 20000) || clip.transcript,
      url: b.url, verticalUrl: b.verticalUrl, squareUrl: b.squareUrl,
      subtitlesUrl: file(b.subtitlesUrl) ? b.subtitlesUrl : clip.subtitlesUrl,
      editStatus: "", editError: "", editShapes: "",
    });
    res.json(row);
  });

  app.put("/api/admin/hosted-episodes/:id/audio", requireAdmin, async (req, res) => {
    if ((req as any).studioHost || (req as any).eventAdmin) return res.status(403).json({ message: "Admins only." });
    try { res.json(await (await import("./hosting.js")).setEpisodeAudio(Number(req.params.id), String(req.body?.key ?? "").trim(), Number(req.body?.durationSec), Number(req.body?.sizeBytes))); }
    catch (err) { res.status((err as { status?: number }).status ?? 500).json({ message: (err as Error).message }); }
  });

  // Admin: an episode's finished video, intro and outro on (5 Dec 2026). Body { key: "show-assets/….mp4" } ("" clears).
  // It's what the preview page plays and what goes to YouTube; refused once the episode is on YouTube.
  app.put("/api/admin/hosted-episodes/:id/video", requireAdmin, async (req, res) => {
    if ((req as any).studioHost || (req as any).eventAdmin) return res.status(403).json({ message: "Admins only." });
    try { res.json(await (await import("./hosting.js")).setEpisodeVideo(Number(req.params.id), String(req.body?.key ?? "").trim())); }
    catch (err) { res.status((err as { status?: number }).status ?? 500).json({ message: (err as Error).message }); }
  });

  // Admin: an episode's private preview link (4 Dec 2026), to send before it goes live. Nothing is sent or changed here.
  app.get("/api/admin/hosted-episodes/:id/preview-link", requireAdmin, async (req, res) => {
    if ((req as any).studioHost || (req as any).eventAdmin) return res.status(403).json({ message: "Admins only." });
    const out = await (await import("./hosting.js")).episodePreviewLink(Number(req.params.id));
    if (!out) return res.status(404).json({ message: "No such episode." });
    res.json(out);
  });

  // Admin: an older uploaded episode picture kept under the -own- name, so listener pages still show it (27 Nov 2026).
  app.post("/api/admin/hosted-episodes/:id/keep-art", requireAdmin, async (req, res) => {
    if ((req as any).studioHost || (req as any).eventAdmin) return res.status(403).json({ message: "Admins only." });
    try { res.json(await keepUploadedArt(Number(req.params.id))); }
    catch (err) { res.status((err as { status?: number }).status ?? 500).json({ message: (err as Error).message }); }
  });

  app.post("/api/admin/hosted-shows/:id/publish-drafts", requireAdmin, async (req, res) => {
    if ((req as any).studioHost || (req as any).eventAdmin) return res.status(403).json({ message: "Admins only." });
    try {
      const b = req.body ?? {};
      res.json(await publishShowDrafts(Number(req.params.id), {
        dryRun: b.dryRun !== false, listenNotes: b.listenNotes === true, announce: b.announce === true,
        mode: b.mode === "today" || b.mode === "weekly" ? b.mode : undefined,
        skipIds: Array.isArray(b.skipIds) ? b.skipIds.map(Number).filter(Number.isFinite) : [],
      }));
    } catch (err) { res.status(400).json({ message: (err as Error).message }); }
  });

  /**
   * Admin: Ask my show follows the SmartLink's show (27 Nov 2026), per account, off by default. GET ?email= shows which
   * show it would follow and how many episodes would need transcribing; PUT { email, on } switches it for that account
   * only. Turning it on spends nothing by itself: new episodes line up the next time they open their SmartLink builder.
   */
  app.get("/api/admin/ask-show/follow-source", requireAdmin, async (req, res) => {
    if ((req as any).studioHost || (req as any).eventAdmin) return res.status(403).json({ message: "Admins only." });
    const email = String(req.query.email ?? "").trim().toLowerCase();
    if (!email) return res.status(400).json({ message: "email?" });
    res.json(await followSourcePreview(email));
  });
  app.put("/api/admin/ask-show/follow-source", requireAdmin, async (req, res) => {
    if ((req as any).studioHost || (req as any).eventAdmin) return res.status(403).json({ message: "Admins only." });
    const email = String(req.body?.email ?? "").trim().toLowerCase();
    if (!email || typeof req.body?.on !== "boolean") return res.status(400).json({ message: "email and on: true or false?" });
    res.json({ email, on: req.body.on, accounts: await setFollowSource(email, req.body.on) });
  });

  /**
   * Admin: a show's voiced intro and outro (27 Nov 2026). With it on, every guest card the package makes for this account
   * becomes the show's own card with a voiced intro written for that guest (agent/voicedIntro.ts). It only acts when the
   * package is on (packageOn), or when an admin makes a guest-card edit by hand. GET ?email=  PUT { email, preset }.
   */
  app.get("/api/admin/voiced-bookends", requireAdmin, async (req, res) => {
    if ((req as any).studioHost || (req as any).eventAdmin) return res.status(403).json({ message: "Admins only." });
    const email = String(req.query.email ?? "").trim().toLowerCase();
    if (!email) return res.status(400).json({ message: "email?" });
    res.json({ email, preset: await voicedPreset(email), packageOn: await packageOn(email) });
  });
  app.put("/api/admin/voiced-bookends", requireAdmin, async (req, res) => {
    if ((req as any).studioHost || (req as any).eventAdmin) return res.status(403).json({ message: "Admins only." });
    const email = String(req.body?.email ?? "").trim().toLowerCase();
    const p = req.body?.preset;
    if (!email || !p || typeof p !== "object") return res.status(400).json({ message: "Give email and preset." });
    const key = (v: unknown) => (typeof v === "string" && /^show-assets\/[\w.-]+$/.test(v) ? v : "");
    const num = (v: unknown, lo: number, hi: number) => { const n = Number(v); return Number.isFinite(n) && n >= lo && n <= hi ? n : NaN; };
    const txt = (v: unknown, n = 80) => String(v ?? "").trim().slice(0, n);
    const say: Record<string, string> = {};
    for (const [k, v] of Object.entries(p.say && typeof p.say === "object" ? p.say : {}).slice(0, 20)) if (txt(k) && txt(v)) say[txt(k)] = txt(v);
    const preset: VoicedPreset = {
      on: !!p.on, voiceId: txt(p.voiceId, 40), model: txt(p.model, 60) || undefined,
      settings: p.settings && typeof p.settings === "object" ? { stability: num(p.settings.stability, 0, 1) || undefined, similarity_boost: num(p.settings.similarity_boost, 0, 1) || undefined, style: num(p.settings.style, 0, 1) || undefined, speed: num(p.settings.speed, 0.7, 1.2) || undefined, use_speaker_boost: typeof p.settings.use_speaker_boost === "boolean" ? p.settings.use_speaker_boost : undefined } : undefined,
      show: txt(p.show), host: txt(p.host), hostFull: txt(p.hostFull), say,
      bedKey: key(p.bedKey), outroAudioKey: key(p.outroAudioKey) || undefined, cardBgKey: key(p.cardBgKey), logoKey: key(p.logoKey) || undefined, footerLeft: txt(p.footerLeft, 40) || undefined,
      voiceLufs: num(p.voiceLufs, -40, -6), leadDb: num(p.leadDb, -40, 6), underDb: num(p.underDb, -60, 0), swellDb: num(p.swellDb, -40, 6),
      leadSec: num(p.leadSec, 0, 15), fadeSec: num(p.fadeSec, 0, 10), tailSec: num(p.tailSec, 1, 20),
      askGuestByEmail: !!p.askGuestByEmail,
      ...(p.photoOptional === true ? { photoOptional: true } : {}),
    };
    // Kept from what's saved unless given (the podcaster sets the words and names in Settings → Intro & outro).
    const was = await voicedPreset(email);
    const words = p.introTemplate === undefined ? was?.introTemplate : txt(p.introTemplate, 400) || undefined;
    if (words) { const w = introProblem(words); if (w) return res.status(400).json({ message: w }); preset.introTemplate = words; }
    if (was?.bedName) preset.bedName = was.bedName;
    if (was?.outroName) preset.outroName = was.outroName;
    // The music cut on the beat to the words (18 Dec 2026): seconds into the bed, its level and the finished loudness.
    if (p.fit && typeof p.fit === "object") {
      const f = { vs: num(p.fit.vs, 0, 60), ve: num(p.fit.ve, 0, 120), mend: num(p.fit.mend, 0, 180), tail: num(p.fit.tail, 0, 15), beatSec: num(p.fit.beatSec, 0.25, 2), bedDb: num(p.fit.bedDb, -60, -10), targetLufs: num(p.fit.targetLufs, -40, -10) };
      if (Object.values(f).some(Number.isNaN) || f.ve <= f.vs + 4 || f.mend < f.ve) return res.status(400).json({ message: "Check fit: vs < ve <= mend, beatSec 0.25–2, bedDb −60 to −10, targetLufs −40 to −10." });
      preset.fit = f;
    }
    const bad: string[] = (["voiceId", "show", "host", "hostFull", "bedKey", "cardBgKey"] as const).filter((k) => !preset[k]);
    bad.push(...(["voiceLufs", "leadDb", "underDb", "swellDb", "leadSec", "fadeSec", "tailSec"] as const).filter((k) => Number.isNaN(preset[k])));
    if (bad.length) return res.status(400).json({ message: `Check: ${bad.join(", ")}.` });
    await storage.setSetting(`voiced:${email}`, JSON.stringify(preset));
    res.json({ email, preset, packageOn: await packageOn(email) });
  });

  /**
   * Admin: an intro and outro we made as video clips (e.g. a voiced intro over the guest card, 27 Nov 2026 for Riccoh's
   * sample), put on one recording as a new Library copy for its owner. Nothing is published or posted; the original, its
   * draft and any earlier copy are untouched. { introKey, outroKey, introName?, outroName?, source?: "clean" | "original" },
   * keys under show-assets/ ending .mp4 (uploaded beforehand).
   */
  app.post("/api/admin/recordings/:id/bookend-edit", requireAdmin, async (req, res) => {
    if ((req as any).studioHost || (req as any).eventAdmin) return res.status(403).json({ message: "Admins only." });
    const rec = await storage.getRecording(Number(req.params.id));
    if (!rec || rec.status !== "Ready") return res.status(404).json({ message: "No such recording." });
    let prev: EpisodeEdit | null = null;
    try { prev = rec.episodeEdit ? JSON.parse(rec.episodeEdit) : null; } catch { prev = null; }
    if (prev && (prev.status === "queued" || prev.status === "running")) return res.status(409).json({ message: "An edit of this episode is already being made." });
    const clip = (v: unknown) => (typeof v === "string" && /^show-assets\/[\w.-]+\.mp4$/.test(v) ? v : "");
    const introKey = clip(req.body?.introKey), outroKey = clip(req.body?.outroKey);
    if (!introKey && !outroKey) return res.status(400).json({ message: "Give an intro or an outro clip (show-assets/….mp4)." });
    const source: EpisodeEdit["source"] = req.body?.source === "clean" ? "clean" : "original";
    // Optional volume of the whole edit: 0.2–1.5, 1 = as is (0.7 = "30% quieter").
    const g = Number(req.body?.gain);
    const gain = Number.isFinite(g) && g >= 0.2 && g <= 1.5 && g !== 1 ? g : 0;
    if (req.body?.gain !== undefined && !gain && g !== 1) return res.status(400).json({ message: "gain is 0.2 to 1.5 (1 = as is)." });
    if (source === "clean") {
      let clean: CleanResult | null = null;
      try { clean = rec.clean ? JSON.parse(rec.clean) : null; } catch { clean = null; }
      if (clean?.status !== "done" || !clean?.videoKey) return res.status(409).json({ message: "The clean episode isn't ready yet." });
    }
    const e: EpisodeEdit = {
      source, trimStart: 0, trimEnd: 0,
      introKey: introKey || undefined, introName: String(req.body?.introName ?? "Intro").slice(0, 120),
      outroKey: outroKey || undefined, outroName: String(req.body?.outroName ?? "Outro").slice(0, 120),
      gain: gain || undefined, quiet: true, // for review: no push to the owner
      status: "queued", at: new Date().toISOString(),
    };
    await storage.setEpisodeEdit(rec.id, JSON.stringify(e));
    res.json({ ok: true, recordingId: rec.id, source, introKey, outroKey, gain: gain || 1 });
  });

  /** Admin: switch a member's package on or off (the template: settings guestcard:<email>). */
  app.post("/api/admin/package", requireAdmin, async (req, res) => {
    if ((req as any).studioHost || (req as any).eventAdmin) return res.status(403).json({ message: "Admins only." });
    const email = String(req.body?.email ?? "").trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return res.status(400).json({ message: "Whose package?" });
    await storage.setSetting(`package:${email}`, JSON.stringify({ on: req.body?.on !== false, since: new Date().toISOString() }));
    res.json({ ok: true, email, on: req.body?.on !== false });
  });

  /** A show's card settings: the foot of the card and the music under it. Defaults come from the show; a person can have their own (setting guestcard:<email>). */
  async function guestCardSettings(email: string): Promise<{ footerLeft: string; footerRight: { strong: string; soft: string }; musicKey: string; sec: number }> {
    let saved: Partial<{ footerLeft: string; footerRight: { strong: string; soft: string }; musicKey: string; sec: number }> = {};
    try { saved = JSON.parse((await storage.getSetting(`guestcard:${email}`)) ?? "{}"); } catch { saved = {}; }
    const profile = await storage.getProfileByEmail(email);
    const show = (profile?.podcastName ?? "").trim();
    const words = show.split(/\s+/).filter(Boolean);
    return {
      footerLeft: saved.footerLeft ?? "militaryvoices.io",
      footerRight: saved.footerRight ?? { strong: words[0] ?? "", soft: words.slice(1).join(" ") },
      musicKey: saved.musicKey ?? "open-road",
      sec: Math.min(12, Math.max(4, Number(saved.sec) || 8)),
    };
  }
  /** The guest saved for this recording (22 Dec 2026): what the Guest card dialog shows again, ready to edit. Reads only. */
  app.get("/api/host/recordings/:id/guest-card", requireHostSession, async (req, res) => {
    noStore(res);
    const email = (getSessionEmail(req) ?? "").trim().toLowerCase();
    const rec = await storage.getRecording(Number(req.params.id));
    if (!rec || rec.email.trim().toLowerCase() !== email) return res.status(404).json({ message: "No such recording." });
    let saved: { name?: string; photoKey?: string } = {};
    try { saved = JSON.parse((await storage.getSetting(`cardguest:${rec.id}`)) ?? "{}"); } catch { saved = {}; }
    let name = saved.name?.trim() ?? "";
    let photoKey = saved.photoKey ?? "";
    if (!name) {
      // Not made in the editor: the guest the recording was sent in with, or the one on its last voiced edit.
      const sent = await guestForRecording(rec.id).catch(() => null);
      let last = "";
      try { last = (JSON.parse(rec.episodeEdit || "{}") as EpisodeEdit).voiced?.guestName?.trim() ?? ""; } catch { last = ""; }
      name = sent?.name?.trim() || last;
      photoKey = sent?.name?.trim() ? sent.photoKey ?? "" : "";
    }
    let photo: string | null = null;
    if (photoKey) {
      try {
        const r = await fetch(await signedRecordingUrl(photoKey, 300));
        if (r.ok) photo = `data:image/jpeg;base64,${(await sharp(Buffer.from(await r.arrayBuffer())).resize(900, 900, { fit: "inside", withoutEnlargement: true }).jpeg({ quality: 85 }).toBuffer()).toString("base64")}`;
      } catch { photo = null; }
    }
    res.json({ name, photo });
  });

  /** Makes the card for one guest: stored for the edit, and a small picture back to show on screen. */
  app.post("/api/host/guest-card", requireHostSession, async (req, res) => {
    const email = (getSessionEmail(req) ?? "").trim().toLowerCase();
    const guestName = String(req.body?.guestName ?? "").trim().slice(0, 60);
    const m = /^data:image\/(?:jpeg|png|webp);base64,(.+)$/i.exec(String(req.body?.photo ?? ""));
    if (!guestName) return res.status(400).json({ message: "Add the guest's name." });
    if (!m) return res.status(400).json({ message: "Add the guest's photo." });
    const guestPhoto = Buffer.from(m[1], "base64");
    if (guestPhoto.length > 6 * 1024 * 1024) return res.status(413).json({ message: "That photo is too big. Try a smaller one." });
    const profile = await storage.getProfileByEmail(email);
    if (!profile?.photoUrl) return res.status(409).json({ message: "Add your own photo to your profile first: it goes on the left of the card." });
    const hostPhoto = Buffer.from(await (await fetch(profile.photoUrl)).arrayBuffer());
    const gc = await guestCardSettings(email);
    try {
      const png = await renderGuestCard({ hostName: profile.hostName || "Host", hostPhoto, guestName, guestPhoto, footerLeft: gc.footerLeft, footerRight: gc.footerRight });
      const key = `show-assets/gc-${Date.now()}-${crypto.randomBytes(4).toString("hex")}.png`;
      await putRecordingObject(key, png, "image/png");
      // The editor says which recording the card is for: keep who the guest is (name and photo) for it, so a voiced intro
      // or outro made for the same recording names them too, instead of the "this episode has a guest" check (22 Dec 2026).
      const recId = Number(req.body?.recordingId);
      if (Number.isSafeInteger(recId) && recId > 0) {
        const own = await storage.getRecording(recId);
        if (own && own.email.trim().toLowerCase() === email) {
          const photoKey = `show-assets/gp-${Date.now()}-${crypto.randomBytes(4).toString("hex")}.jpg`;
          await putRecordingObject(photoKey, guestPhoto, "image/jpeg");
          await storage.setSetting(`cardguest:${recId}`, JSON.stringify({ name: guestName, photoKey }));
        }
      }
      const preview = await sharp(png).resize(960).jpeg({ quality: 82 }).toBuffer();
      res.json({ key, sec: gc.sec, preview: `data:image/jpeg;base64,${preview.toString("base64")}` });
    } catch (err) {
      console.error("Guest card failed:", err);
      res.status(500).json({ message: "Couldn't make the card. Check the photos and try again." });
    }
  });

  /** "Edit episode": trim, intro, outro — made by the clipper into a new copy in the Library. */
  app.post("/api/host/recordings/:id/episode-edit", requireHostSession, async (req, res) => {
    const email = (getSessionEmail(req) ?? "").trim().toLowerCase();
    const rec = await storage.getRecording(Number(req.params.id));
    if (!rec || rec.email.trim().toLowerCase() !== email) return res.status(404).json({ message: "No such recording." });
    let prev: EpisodeEdit | null = null;
    try { prev = rec.episodeEdit ? JSON.parse(rec.episodeEdit) : null; } catch { prev = null; }
    if (prev && (prev.status === "queued" || prev.status === "running")) return res.status(409).json({ message: "An edit of this episode is already being made." });
    const b = req.body ?? {};
    const source: EpisodeEdit["source"] = b.source === "clean" ? "clean" : "original";
    let clean: CleanResult | null = null;
    try { clean = rec.clean ? JSON.parse(rec.clean) : null; } catch { clean = null; }
    if (source === "clean" && !clean?.videoKey) return res.status(409).json({ message: "The clean episode isn't ready yet." });
    const key = (v: unknown) => (typeof v === "string" && /^show-assets\/[\w.-]+$/.test(v) ? v : undefined);
    const trimStart = Math.max(0, Number(b.trimStart) || 0);
    const trimEnd = Math.max(0, Number(b.trimEnd) || 0);
    if (trimEnd && trimEnd < trimStart + 5) return res.status(400).json({ message: "The end has to come after the start." });
    // Middle cuts: inside the kept part, at least half a second each, merged where they touch.
    const keepTo = trimEnd || Number.MAX_SAFE_INTEGER;
    const cuts: [number, number][] = [];
    for (const c of (Array.isArray(b.cuts) ? b.cuts : []).slice(0, 50)) {
      const from = Math.max(trimStart, Number(c?.[0]) || 0);
      const to = Math.min(keepTo, Number(c?.[1]) || 0);
      if (to - from >= 0.5) cuts.push([from, to]);
    }
    cuts.sort((x, y) => x[0] - y[0]);
    const merged: [number, number][] = [];
    for (const c of cuts) {
      const last = merged[merged.length - 1];
      if (last && c[0] <= last[1]) last[1] = Math.max(last[1], c[1]);
      else merged.push([c[0], c[1]]);
    }
    // The show's voiced intro and outro (18 Dec 2026, the Pōstify editor): `voiced: true` for both ends, or { intro, outro }.
    // The server makes the card and keeps the episode's guest and words; the editor never builds a card. An end that isn't
    // voiced takes the body's introKey/outroKey, or nothing.
    const want = b.voiced === true ? { intro: true, outro: true } : b.voiced && typeof b.voiced === "object" ? { intro: b.voiced.intro === true, outro: b.voiced.outro === true } : { intro: false, outro: false };
    let voiced: EpisodeEdit["voiced"];
    let card: string | undefined;
    if (want.intro || want.outro) {
      const preset = await voicedPreset(email);
      if (!preset?.on) return res.status(409).json({ message: "This show has no voiced intro yet. Set it up in Settings, Intro & outro." });
      const pv = prev?.voiced;
      // The guest made in the editor's Guest card for this recording counts as named (22 Dec 2026): a voiced end made
      // after it names them and has their photo, and the solo check ("this episode has a guest") is not carried over.
      let cardGuest: { name?: string; photoKey?: string } = {};
      try { cardGuest = JSON.parse((await storage.getSetting(`cardguest:${rec.id}`)) ?? "{}"); } catch { cardGuest = {}; }
      // What they typed in the Guest card is the latest word on who the guest is (a fixed spelling included).
      const named = typeof b.guestName === "string" ? b.guestName.trim().slice(0, 120) : cardGuest.name?.trim() ? cardGuest.name.trim().slice(0, 120) : undefined;
      // The guest it was sent in with (Send us a recording, 18 Dec 2026): no one types them again.
      const sentWith = await guestForRecording(rec.id).catch(() => null);
      const guestName = named ?? pv?.guestName ?? sentWith?.name;
      if (guestName === undefined) return res.status(409).json({ message: "Who was the guest? Add their name first." });
      const sameGuest = !!pv && pv.guestName === guestName;
      const oldCard = pv?.cardKey ?? (pv && pv.intro !== false && prev?.introKey && /\.png$/i.test(prev.introKey) ? prev.introKey : undefined);
      // Whether the card shows the guest's photo (18 Dec 2026): Settings' preview reads it on a photo-optional show.
      let withPhoto: boolean | undefined = pv?.guestPhoto;
      if (sameGuest && oldCard) card = oldCard;
      else {
        // A new guest needs their photo: one the editor uploaded, or the "next guest" set ahead under the same name.
        let photoKey = key(b.guestPhotoKey);
        if (!photoKey && guestName && cardGuest.photoKey && cardGuest.name?.trim().toLowerCase() === guestName.toLowerCase()) photoKey = key(cardGuest.photoKey);
        if (!photoKey && guestName && sentWith?.photoKey && sentWith.name.toLowerCase() === guestName.toLowerCase()) photoKey = sentWith.photoKey;
        if (!photoKey && guestName) {
          try { const ng = JSON.parse((await storage.getSetting(`nextguest:${email}`)) ?? "{}") as { name?: string; photoKey?: string }; if (ng.name?.trim().toLowerCase() === guestName.toLowerCase()) photoKey = ng.photoKey; } catch { /* none */ }
        }
        // A show whose guest photo is optional (Bounce Back, 18 Dec 2026): no photo, the card shows the host alone.
        if (guestName && !photoKey && !preset.photoOptional) return res.status(409).json({ message: `Add a photo of ${guestName} for the card.` });
        try {
          const photo = photoKey ? Buffer.from(await (await fetch(await signedRecordingUrl(photoKey, 600))).arrayBuffer()) : undefined;
          card = await voicedCard(email, preset, guestName, photo);
          withPhoto = !!guestName.trim() && !!photo;
        } catch (err) { return res.status(409).json({ message: (err as Error).message }); }
      }
      voiced = {
        preset, guestName, cardKey: card, ...(withPhoto !== undefined ? { guestPhoto: withPhoto } : {}), intro: want.intro, outro: want.outro && !!preset.outroAudioKey,
        // The words heard in the editor's preview are the words the saved intro says (22 Dec 2026); else the last ones for this guest.
        ...(want.intro && typeof b.introText === "string" && b.introText.trim() ? { introText: b.introText.trim().slice(0, 600) } : sameGuest && pv?.introText ? { introText: pv.introText } : {}),
        // Still no guest known and none named now: the worker checks the episode has none, as before.
        ...(sameGuest && pv?.soloCheck && named === undefined ? { soloCheck: true } : {}),
        ...(sameGuest && pv?.findGuest && named === undefined ? { findGuest: true } : {}),
      };
    }
    const e: EpisodeEdit = {
      source, trimStart, trimEnd,
      cuts: merged.length ? merged : undefined,
      introKey: want.intro ? card : key(b.introKey),
      introName: want.intro ? (voiced!.guestName ? `Voiced intro: ${voiced!.guestName}` : "Voiced intro (solo)") : String(b.introName ?? "").slice(0, 120) || undefined,
      outroKey: voiced?.outro ? card : want.outro ? undefined : key(b.outroKey),
      outroName: voiced?.outro ? "Voiced outro" : want.outro ? undefined : String(b.outroName ?? "").slice(0, 120) || undefined,
      voiced,
      introTransition: EDIT_TRANSITIONS.includes(b.introTransition) ? b.introTransition : undefined,
      outroTransition: EDIT_TRANSITIONS.includes(b.outroTransition) ? b.outroTransition : undefined,
      music: await (async () => {
        const out: EpisodeMusic[] = [];
        for (const m of (Array.isArray(b.music) ? b.music : []).slice(0, 10)) {
          const from = Math.max(0, Number(m?.from) || 0);
          const to = Number(m?.to) || 0;
          const track = typeof m?.key === "string" ? await storage.getMusic(m.key) : undefined;
          if (!track || to - from < 1) continue;
          out.push({ key: track.key, name: track.name, from, to, level: m?.level === "full" ? "full" : "under" });
        }
        return out.length ? out : undefined;
      })(),
      focus: b.focus === true || undefined,
      status: "queued", at: new Date().toISOString(),
    };
    if ((!want.intro && e.introKey && /\.png$/i.test(e.introKey)) || (!voiced?.outro && e.outroKey && /\.png$/i.test(e.outroKey))) {
      const gc = await guestCardSettings(email);
      e.cardMusicKey = gc.musicKey || undefined;
      e.cardSec = gc.sec;
    }
    if (!e.trimStart && !e.trimEnd && !e.cuts && !e.introKey && !e.outroKey && !e.music && !e.focus) return res.status(400).json({ message: "Trim it, cut a section, add music, or add an intro or outro, first." });
    await storage.setEpisodeEdit(rec.id, JSON.stringify(e));
    res.json(e);
  });

  /**
   * This episode's voiced intro and outro, for the Pōstify editor's tiles (18 Dec 2026). Read-only. on:false when the show
   * has no voiced preset. introUrl/outroVideoUrl are the finished pieces once the worker has made them; before that, the
   * card and the music (musicUrl) stand in. Never calls the voice or the writer.
   */
  app.get("/api/host/recordings/:id/voiced", requireHostSession, async (req, res) => {
    noStore(res);
    const email = (getSessionEmail(req) ?? "").trim().toLowerCase();
    const rec = await storage.getRecording(Number(req.params.id));
    if (!rec || rec.email.trim().toLowerCase() !== email) return res.status(404).json({ message: "No such recording." });
    const preset = await voicedPreset(email);
    // No voiced preset: a show with hand-made intros (Frank) gets its last one for the tile, Play and Upload only.
    if (!preset?.on) return res.json({ on: false, hand: await handBookends(email, rec.id).catch(() => null) });
    let e: EpisodeEdit | null = null;
    try { e = rec.episodeEdit ? JSON.parse(rec.episodeEdit) : null; } catch { e = null; }
    const v = e?.voiced;
    const sign = async (k?: string) => (k ? await signedRecordingUrl(k, 600).catch(() => "") : "");
    const cardKey = v ? v.cardKey ?? (v.intro !== false ? e?.introKey : e?.outroKey) : undefined;
    res.json({
      on: true,
      status: v ? e!.status : "none",
      intro: v ? v.intro !== false : false,
      outro: v ? v.outro !== false && !!preset.outroAudioKey : false,
      cardUrl: await sign(cardKey),
      guestName: v?.guestName ?? null,
      // The guest it was sent in with (Send us a recording, 18 Dec 2026), for the editor to start from.
      sentGuest: await guestForRecording(rec.id).then(async (g) => (g ? { name: g.name, photoUrl: await sign(g.photoKey) } : null)).catch(() => null),
      introText: v?.introText ?? null,
      // The show's own words, for the editor's Play before the voice is made (22 Dec 2026, "the intro is just music, it needs
      // the verbiage"): the guest and the topic are written from the episode when it is saved, so they show as blanks.
      introWords: fillIntro(preset.introTemplate?.trim() || DEFAULT_INTRO, { show: preset.show, host: preset.host, hostFull: preset.hostFull, title: rec.title }, "[your guest]", "[what the episode is about]", "[a short story about the episode]"),
      voiceName: INTRO_OUTRO_VOICES.find((x) => x.id === preset.voiceId)?.name ?? "Your voice",
      musicName: preset.bedName || "Your show's music",
      musicUrl: await sign(preset.bedKey),
      outroName: preset.outroName || (preset.outroAudioKey ? "Your show's outro" : null),
      outroUrl: await sign(preset.outroAudioKey),
      introUrl: (await sign(v?.introClipKey)) || null,
      introSec: v?.introSec ?? null,
      outroVideoUrl: (await sign(v?.outroClipKey)) || null,
      outroSec: v?.outroSec ?? null,
      resultId: v && e!.status === "done" ? e!.resultId ?? null : null,
      error: v && e!.status === "failed" ? e!.error ?? "" : null,
    });
  });

  /**
   * The voiced intro, heard before the episode is saved (22 Dec 2026, "the intro is just music, it needs the verbiage").
   * The words are written by the worker's own writer (agent/voicedIntro.ts) from this episode's transcript and read in the show's
   * voice with the site's key; the editor mixes them over the music. The editor sends these words back when it saves, so the
   * saved intro says exactly what was previewed. Kept per episode and per wording, so a second Play costs nothing; a few new
   * ones a day per account.
   */
  const PREVIEWS_A_DAY = 12;
  app.post("/api/host/recordings/:id/voiced/preview", requireHostSession, async (req, res) => {
    noStore(res);
    try {
      const email = (getSessionEmail(req) ?? "").trim().toLowerCase();
      const rec = await storage.getRecording(Number(req.params.id));
      if (!rec || rec.email.trim().toLowerCase() !== email) return res.status(404).json({ message: "No such recording." });
      const preset = await voicedPreset(email);
      if (!preset?.on) return res.status(409).json({ message: "This show has no voiced intro yet. Set it up in Settings, Intro & outro." });
      let e: EpisodeEdit | null = null;
      try { e = rec.episodeEdit ? JSON.parse(rec.episodeEdit) : null; } catch { e = null; }
      const pv = e?.voiced;
      const sentWith = await guestForRecording(rec.id).catch(() => null);
      // The guest saved in the editor's Guest card counts here as it does when the episode is saved (23 Dec 2026).
      const guestName = voicedGuest(req.body?.guestName, await storage.getSetting(`cardguest:${rec.id}`).catch(() => null), pv?.guestName, sentWith?.name);
      const template = preset.introTemplate?.trim() || DEFAULT_INTRO;
      const levels = { voiceLufs: preset.voiceLufs, leadDb: preset.leadDb, underDb: preset.underDb, swellDb: preset.swellDb, leadSec: preset.leadSec, fadeSec: preset.fadeSec, tailSec: preset.tailSec };
      const music = preset.bedKey ? await signedRecordingUrl(preset.bedKey, 900).catch(() => "") : "";
      if (guestName === undefined) {
        // Nobody named yet: the words with the blanks, no voice. The guest's name is asked for when the episode is saved.
        return res.json({ words: fillIntro(template, { show: preset.show, host: preset.host, hostFull: preset.hostFull, title: rec.title }, "[your guest]", "[what the episode is about]", "[a short story about the episode]"), needsGuest: true, levels, musicUrl: music });
      }
      const sameGuest = !!pv && pv.guestName === guestName;
      const saved = sameGuest && pv?.introText ? pv.introText : "";
      const sig = crypto.createHash("sha1").update(JSON.stringify([preset.voiceId, preset.model ?? "", preset.settings ?? {}, preset.say ?? {}, template, guestName, rec.title, saved])).digest("hex");
      const cacheKey = `voiced-preview:${rec.id}`;
      const sign = (k: string) => signedRecordingUrl(k, 900).catch(() => "");
      try {
        const hit = JSON.parse((await storage.getSetting(cacheKey)) || "null") as { sig: string; words: string; audioKey: string } | null;
        if (hit?.sig === sig && hit.audioKey) {
          const url = await sign(hit.audioKey);
          if (url) return res.json({ words: hit.words, voiceUrl: url, cached: true, levels, musicUrl: music });
        }
      } catch { /* none kept */ }
      const key = (process.env.ELEVENLABS_API_KEY || process.env.ELEVEN_LABS_API_KEY || "").trim();
      if (!key) return res.status(503).json({ message: "The voice isn't available right now." });
      const day = new Date().toISOString().slice(0, 10);
      const countKey = `voiced-previews:${email}`;
      let used = { day, n: 0 };
      try { const u = JSON.parse((await storage.getSetting(countKey)) || "null"); if (u?.day === day) used = u; } catch { /* first today */ }
      if (used.n >= PREVIEWS_A_DAY) return res.status(429).json({ message: "That's enough previews for today. Save the episode and your voice reads it then." });
      await storage.setSetting(countKey, JSON.stringify({ day, n: used.n + 1 }));
      const v = { ...preset, guestName, title: rec.title, bedUrl: "", introText: saved || undefined, findGuest: !guestName && !!preset.photoOptional } as unknown as VoicedBookends;
      let words: string;
      try { words = await writeIntroLine(v, storedTranscript(rec.transcriptJson)); } catch (err) {
        const m = (err as Error).message;
        return res.status(409).json({ message: /transcript/i.test(m) ? "The words are written from the conversation, and this episode's transcript isn't ready yet. Try again in a few minutes." : "We couldn't write the words just now. Try again in a minute." });
      }
      const r = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(preset.voiceId)}?output_format=mp3_44100_128`, {
        method: "POST", signal: AbortSignal.timeout(60_000),
        headers: { "xi-api-key": key, "content-type": "application/json" },
        body: JSON.stringify({ text: spoken(v, words), model_id: preset.model || "eleven_multilingual_v2", voice_settings: { stability: 0.5, similarity_boost: 0.8, style: 0.2, ...(preset.settings ?? {}) } }),
      }).catch(() => null);
      if (!r?.ok) return res.status(502).json({ message: "The voice didn't come back. Try again in a minute." });
      const audio = Buffer.from(await r.arrayBuffer());
      const audioKey = `voiced-preview/${rec.id}-${sig.slice(0, 12)}.mp3`;
      let url = "";
      try { await putRecordingObject(audioKey, audio, "audio/mpeg"); url = await sign(audioKey); await storage.setSetting(cacheKey, JSON.stringify({ sig, words, audioKey })); } catch { url = ""; }
      res.json({ words, ...(url ? { voiceUrl: url } : { voiceBase64: audio.toString("base64") }), cached: false, levels, musicUrl: music });
    } catch (err) {
      console.error("Voiced preview failed:", (err as Error).message);
      res.status(500).json({ message: "We couldn't make the preview just now. Try again in a minute." });
    }
  });

  /** What a show's voiced intro is set to, and what its last edit did, for a recording (22 Dec 2026). Read-only; the script key only. Names no one. */
  app.get("/api/admin/voiced-preset", async (req, res) => {
    if (!(await adminKeyOk(req))) return res.status(401).json({ message: "Admin only." });
    noStore(res);
    const rec = await storage.getRecording(Number(req.query.recordingId));
    if (!rec) return res.status(404).json({ message: "No such recording." });
    const p = await voicedPreset(rec.email.trim().toLowerCase());
    let e: EpisodeEdit | null = null;
    try { e = rec.episodeEdit ? JSON.parse(rec.episodeEdit) : null; } catch { e = null; }
    const v = e?.voiced;
    res.json({
      preset: p ? {
        on: p.on, voice: INTRO_OUTRO_VOICES.find((x) => x.id === p.voiceId)?.name ?? "not in the list", model: p.model ?? null,
        show: p.show, host: p.host, hostFull: p.hostFull, sayKeys: Object.keys(p.say ?? {}),
        introTemplate: p.introTemplate ?? null, usesDefaultWords: !p.introTemplate?.trim(),
        hasMusic: !!p.bedKey, musicName: p.bedName ?? null, hasOutro: !!p.outroAudioKey, outroName: p.outroName ?? null,
        photoOptional: !!p.photoOptional, fitted: !!p.fit,
      } : null,
      edit: e ? {
        status: e.status ?? null, voiced: !!v, intro: v ? v.intro !== false : null, outro: v ? v.outro !== false : null, hasGuestName: !!v?.guestName,
        introText: v?.introText ?? null, introClipMade: !!v?.introClipKey, introSec: v?.introSec ?? null, outroClipMade: !!v?.outroClipKey, error: e.status === "failed" ? e.error ?? "" : null,
      } : null,
    });
  });

  /** Show voices the worker may read an intro in (Warriors' Voice: Matilda, approved 27 Nov 2026). Add a show's voice here with its preset. */
  const VOICED_TTS_VOICES = new Set(["XrExE9yKIg1WjnnlVkGX"]);
  /** The worker's voiced intro, read with the site's ElevenLabs key (the worker's key can't do text-to-speech). */
  app.post("/api/agent/voiced-tts", requireAgent, async (req, res) => {
    const key = (process.env.ELEVENLABS_API_KEY || process.env.ELEVEN_LABS_API_KEY || "").trim();
    if (!key) return res.status(503).json({ message: "No ElevenLabs key on the site." });
    const b = req.body ?? {};
    const voiceId = String(b.voiceId ?? "");
    const text = String(b.text ?? "");
    // Never an open proxy (PM, 27 Nov): the approved preset voices only, an intro's length, and a few an hour.
    if (!VOICED_TTS_VOICES.has(voiceId)) return res.status(403).json({ message: "Not an approved show voice." });
    if (!text.trim() || text.length > 700) return res.status(400).json({ message: "The script is empty or longer than an intro (700 characters)." });
    const hour = new Date().toISOString().slice(0, 13);
    let used: { hour: string; n: number } = { hour, n: 0 };
    try { const u = JSON.parse((await storage.getSetting("voiced-tts:used")) || "null"); if (u?.hour === hour) used = u; } catch { /* fresh */ }
    if (used.n >= 20) return res.status(429).json({ message: "Too many voiced intros this hour." });
    await storage.setSetting("voiced-tts:used", JSON.stringify({ hour, n: used.n + 1 }));
    const vs = b.voice_settings && typeof b.voice_settings === "object" ? b.voice_settings : {};
    const r = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${voiceId}?output_format=mp3_44100_128`, {
      method: "POST", signal: AbortSignal.timeout(90_000),
      headers: { "xi-api-key": key, "content-type": "application/json" },
      body: JSON.stringify({ text, model_id: /^[\w.-]{1,60}$/.test(String(b.model_id ?? "")) ? b.model_id : "eleven_multilingual_v2", voice_settings: { stability: Number(vs.stability) || 0.5, similarity_boost: Number(vs.similarity_boost) || 0.8, style: Number(vs.style) || 0, ...(Number(vs.speed) >= 0.7 && Number(vs.speed) <= 1.2 ? { speed: Number(vs.speed) } : {}), ...(typeof vs.use_speaker_boost === "boolean" ? { use_speaker_boost: vs.use_speaker_boost } : {}) } }),
    }).catch(() => null);
    if (!r?.ok) return res.status(502).json({ message: `ElevenLabs ${r?.status ?? "unreachable"}` });
    res.setHeader("content-type", "audio/mpeg");
    res.send(Buffer.from(await r.arrayBuffer()));
  });

  app.post("/api/agent/episode-edits/:id/done", requireAgent, async (req, res) => {
    const rec = await storage.getRecording(Number(req.params.id));
    if (!rec) return res.status(404).json({ message: "No such recording." });
    const videoKey = typeof req.body?.videoKey === "string" && /^clean\/[\w.-]+$/.test(req.body.videoKey) ? req.body.videoKey : "";
    if (!videoKey) return res.status(400).json({ message: "No file." });
    const copy = await storage.saveEditedCopy(rec, videoKey, Number(req.body?.durationSec) || rec.durationSec);
    let e: any = {};
    try { e = JSON.parse(rec.episodeEdit); } catch { e = {}; }
    const introText = typeof req.body?.introText === "string" ? req.body.introText.slice(0, 600) : "";
    if (introText && e.voiced) e.voiced = { ...e.voiced, introText };
    // The voiced intro and outro on their own (18 Dec 2026), for Play in the editor.
    if (e.voiced) {
      const clip = (v: unknown) => (typeof v === "string" && /^clean\/[\w.-]+$/.test(v) ? v : undefined);
      const sec = (v: unknown) => (Number(v) > 0 && Number(v) < 600 ? Math.round(Number(v) * 10) / 10 : undefined);
      const b = req.body ?? {};
      e.voiced = { ...e.voiced, introClipKey: clip(b.introClipKey), introSec: sec(b.introSec), outroClipKey: clip(b.outroClipKey), outroSec: sec(b.outroSec) };
    }
    await storage.setEpisodeEdit(rec.id, JSON.stringify({ ...e, status: "done", resultId: copy.id, error: undefined, at: new Date().toISOString() }));
    // A Production episode moves onto this copy when it carries the show's voiced intro and outro (7 Dec 2026).
    try {
      const took = await episodesTakeEdit(rec.id, copy.id, !!e.voiced);
      if (took.moved.length) console.log(`Edit ${rec.id} → ${copy.id}: episode ${took.moved.join(", ")} now uses it`);
      if (took.noCard.length) await slackNote(`:frame_with_picture: The edited copy of "${rec.title || rec.id}" (Library #${copy.id}) is ready, but the show has no voiced intro and outro set up, so episode ${took.noCard.join(", ")} stays on the plain recording and its YouTube video has no intro or outro. Set up the show's card in Admin, or set the video by hand.`).catch(() => undefined);
    } catch (err) { console.error("Episode onto edited copy failed:", (err as Error).message); }
    res.json({ id: copy.id });
    if (rec.email && !e.quiet) pushAfter(rec.email, { title: "Your edited episode is ready", body: `${rec.title || "Your episode"} (edited) is in your Library.`, url: "/host/dashboard/recordings", tag: `edit-${rec.id}` });
  });

  app.post("/api/agent/episode-edits/:id/failed", requireAgent, async (req, res) => {
    const rec = await storage.getRecording(Number(req.params.id));
    if (!rec) return res.status(404).json({ message: "No such recording." });
    let e: any = {};
    try { e = JSON.parse(rec.episodeEdit); } catch { e = {}; }
    // requeue: the worker is shutting down mid-edit and hands it back, rather
    // than leaving it "running" until the stale rule reclaims it.
    const next = req.body?.requeue ? { ...e, status: "queued", error: undefined } : { ...e, status: "failed", error: String(req.body?.error ?? "").slice(0, 300) };
    await storage.setEpisodeEdit(rec.id, JSON.stringify({ ...next, at: new Date().toISOString() }));
    res.json({ ok: true });
    // A voiced edit that failed holds its episode off YouTube (never the plain cut instead): the team hears now.
    if (!req.body?.requeue && e.voiced) await slackNote(`:warning: ${e.voiced.preset?.show ? `${e.voiced.preset.show}: ` : ""}the intro for "${rec.title || rec.id}" (Library #${rec.id}) couldn't be made: ${String(req.body?.error ?? "no reason given").slice(0, 200)}. The episode is waiting: it stays a draft and off YouTube until it has its intro. Re-run it from Admin (guest card edit), or give it its intro by hand.`).catch(() => undefined);
  });

  // Recommended edits: the worker listens to the episode and says where it
  // really starts and ends, and what could come out of the middle.
  app.post("/api/host/recordings/:id/suggest-edits", requireHostSession, async (req, res) => {
    const email = (getSessionEmail(req) ?? "").trim().toLowerCase();
    const rec = await storage.getRecording(Number(req.params.id));
    if (!rec || rec.email.trim().toLowerCase() !== email) return res.status(404).json({ message: "No such recording." });
    const prev = parseEditSuggest(rec.editSuggest);
    if (prev && (prev.status === "queued" || prev.status === "running")) return res.json(prev);
    let clean: CleanResult | null = null;
    try { clean = rec.clean ? JSON.parse(rec.clean) : null; } catch { clean = null; }
    const source: "clean" | "original" = req.body?.source === "clean" && clean?.videoKey ? "clean" : "original";
    const next: EditSuggest = { status: "queued", source, at: new Date().toISOString() };
    await storage.setEditSuggest(rec.id, JSON.stringify(next));
    res.json(next);
  });
  app.post("/api/agent/suggest-edits/:id/done", requireAgent, async (req, res) => {
    const rec = await storage.getRecording(Number(req.params.id));
    if (!rec) return res.status(404).json({ message: "No such recording." });
    const prev = parseEditSuggest(rec.editSuggest);
    const d = rec.durationSec || Number.MAX_SAFE_INTEGER;
    const items: EditSuggestion[] = (Array.isArray(req.body?.items) ? req.body.items : []).slice(0, 30).map((i: Record<string, unknown>) => ({
      kind: i.kind === "start" || i.kind === "end" ? i.kind : "cut",
      from: Math.max(0, Number(i.from) || 0),
      to: Math.min(d, Number(i.to) || 0),
      reason: String(i.reason ?? "").slice(0, 300),
    })).filter((i: EditSuggestion) => i.to - i.from >= 0.5);
    await storage.setEditSuggest(rec.id, JSON.stringify({ ...(prev ?? { source: "original" }), status: "done", items, error: undefined, at: new Date().toISOString() }));
    res.json({ ok: true });
  });
  app.post("/api/agent/suggest-edits/:id/failed", requireAgent, async (req, res) => {
    const rec = await storage.getRecording(Number(req.params.id));
    if (!rec) return res.status(404).json({ message: "No such recording." });
    const prev = parseEditSuggest(rec.editSuggest);
    await storage.setEditSuggest(rec.id, JSON.stringify({ ...(prev ?? { source: "original" }), status: "failed", error: String(req.body?.error ?? "").slice(0, 300), at: new Date().toISOString() }));
    res.json({ ok: true });
  });

  /** The clipper has remade a clip with its new text: swap the files and the words in together. */
  app.post("/api/agent/clip-edits/:id/done", requireAgent, async (req, res) => {
    const clip = await storage.getClip(Number(req.params.id));
    if (!clip) return res.status(404).json({ message: "No such clip." });
    const b = req.body ?? {};
    const ok = (u: unknown): u is string => typeof u === "string" && /^https?:\/\//.test(u);
    if (!ok(b.url) && !ok(b.verticalUrl) && !ok(b.squareUrl)) return res.status(400).json({ message: "No files came back." });
    await storage.updateClip(clip.id, {
      title: clip.editTitle || clip.title,
      // One shape made again shows the show's name when the clip has no subtitle of its own. It still has none after, or the thumbnail they just saved would read as out of date.
      subtitle: clip.editShapes.startsWith("only:") && !clip.subtitle ? "" : clip.editSubtitle,
      url: ok(b.url) ? b.url : clip.url,
      verticalUrl: ok(b.verticalUrl) ? b.verticalUrl : clip.verticalUrl,
      squareUrl: ok(b.squareUrl) ? b.squareUrl : clip.squareUrl,
      editStatus: "",
      editError: "",
      // A one-off "only these shapes" remake is done: the next edit remakes every shape again.
      ...(clip.editShapes.startsWith("only:") ? { editShapes: "" } : {}),
    });
    // It had music: the remake came back without it, so mix it again (from these new files).
    const rec = await storage.getRecording(clip.recordingId);
    const mix = rec ? parseMusicMix(rec.musicMix) : null;
    if (rec && mix && mix.status === "done") {
      // A shape that wasn't remade: its file from before the music, not the one with music in it, or it would get the track twice.
      const was = mix.orig?.[String(clip.id)] ?? clip;
      const orig = { ...(mix.orig ?? {}), [String(clip.id)]: { url: ok(b.url) ? b.url : was.url, verticalUrl: ok(b.verticalUrl) ? b.verticalUrl : was.verticalUrl, squareUrl: ok(b.squareUrl) ? b.squareUrl : was.squareUrl } };
      await storage.setMusicMix(rec.id, JSON.stringify({ ...mix, orig, status: "queued", at: new Date().toISOString() }));
    }
    res.json({ ok: true });
  });

  app.post("/api/agent/clip-edits/:id/failed", requireAgent, async (req, res) => {
    const clip = await storage.getClip(Number(req.params.id));
    if (!clip) return res.status(404).json({ message: "No such clip." });
    await storage.updateClip(clip.id, { editStatus: "failed", editError: String(req.body?.error ?? "").slice(0, 300), ...(clip.editShapes.startsWith("only:") ? { editShapes: "" } : {}) });
    res.json({ ok: true });
  });

  app.get("/api/admin/recordings/:id/clips", requireAdmin, async (req, res) => {
    noStore(res);
    res.json(await storage.listClips(Number(req.params.id)));
  });

  /** Re-run the clipper on a recording — after a failure, or for a second opinion. */
  /**
   * Every recording with its clips, in one call.
   *
   * There was no way to see a clip in the admin at all — the per-recording
   * endpoint existed and nothing rendered it, so checking what the clipper
   * produced meant calling the API by hand. On the day that is forty-eight
   * segments finishing with nobody able to tell a good pick from a bad one.
   */
  app.get("/api/admin/clips", requireAdmin, async (req, res) => {
    noStore(res);
    const featured = await storage.getFeaturedEvent();
    const eventId = Number(req.query.eventId) || featured.id;
    const all = await storage.listRecordings();
    // Each podcaster's own segment, cut from the day and put in their Library
    // (admin "library/add": a studio file, no event) — first, so every show is here.
    const segments = all.filter((r) => r.eventId === 0 && r.url.startsWith("studio/") && r.clipStatus !== "none");
    const recordings = [
      ...segments,
      ...all.filter((r) => r.eventId === eventId && (r.clipStatus !== "none" || r.status === "Ready")),
    ];
    const withClips = await Promise.all(
      recordings.map(async (r) => ({
        id: r.id,
        title: r.title,
        status: r.status,
        durationSec: r.durationSec,
        sizeBytes: r.sizeBytes,
        startedAt: r.startedAt,
        signupId: r.signupId,
        email: r.email,
        clipStatus: r.clipStatus,
        clipError: r.clipError,
        clipClaimedAt: r.clipClaimedAt,
        segment: r.eventId === 0,
        clips: await storage.listClips(r.id),
      })),
    );
    // Clips cut from an episode a podcaster sent, before the day: no
    // recording behind them, so one row per show, above the day's recordings.
    const signups = await storage.listSignups(eventId);
    const fromEpisodes = (await storage.listClips(0)).filter((c) => c.eventId === eventId);
    const bySignup = new Map<number, typeof fromEpisodes>();
    for (const c of fromEpisodes) bySignup.set(c.signupId ?? 0, [...(bySignup.get(c.signupId ?? 0) ?? []), c]);
    const episodeRows = Array.from(bySignup.entries()).map(([signupId, list]) => {
      const sg = signups.find((x) => x.id === signupId);
      return {
        id: -signupId, title: `${sg?.podcastName.trim() || sg?.hostName || "Episode"} · from their episode`, status: "Episode",
        durationSec: 0, sizeBytes: 0, startedAt: list[0]?.createdAt ?? "", signupId, email: sg?.email ?? list[0]?.email ?? "",
        clipStatus: "done", clipError: "", clipClaimedAt: "", clips: list.sort((a, b) => a.startSec - b.startSec),
      };
    }).sort((a, b) => (signups.find((x) => x.id === a.signupId)?.slotIndex ?? 0) - (signups.find((x) => x.id === b.signupId)?.slotIndex ?? 0));
    // Clips cut from a podcaster's own episode live on their dashboard, not here
    // (Andrew, 30 Sep): admin shows the event's own recordings only. ?episodes=1 still lists them.
    res.json(req.query.episodes === "1" ? [...episodeRows, ...withClips] : withClips);
  });

  /**
   * What Pōstify did, episode by episode: clips made, fillers, false starts and
   * pauses taken out, minutes trimmed, how long it took. For marketing, so the
   * totals are the headline and every row is there to back them up.
   * "marathon" = the day's own recordings and the segments cut from them.
   */
  app.get("/api/admin/postify/stats", requireAdmin, async (_req, res) => {
    noStore(res);
    const ev = await storage.getFeaturedEvent();
    const eventId = ev.id;
    // On the day only, from an hour before the start: rehearsals and test cuts aren't the Marathon.
    const from = Date.parse(ev.startAtUtc) - 3600_000;
    const counts = await storage.countClipsByRecording();
    const rows = (await storage.listRecordings())
      .filter((r) => r.clipStatus === "done")
      .map((r) => {
        let c: CleanResult | null = null;
        let p: ClipProgress | null = null;
        try { c = r.clean ? (JSON.parse(r.clean) as CleanResult) : null; } catch { c = null; }
        try { p = r.clipProgress ? (JSON.parse(r.clipProgress) as ClipProgress) : null; } catch { p = null; }
        const done = c?.status === "done";
        const took = p?.stage === "done" && p.startedAt && p.at ? Math.max(0, (Date.parse(p.at) - Date.parse(p.startedAt)) / 1000) : 0;
        return {
          id: r.id,
          title: r.title,
          email: r.email,
          at: r.startedAt,
          marathon: (r.eventId === eventId || (r.eventId === 0 && r.url.startsWith("studio/"))) && Date.parse(r.startedAt) >= from,
          durationSec: r.durationSec,
          clips: counts.get(r.id) ?? 0,
          cleaned: done,
          fillers: done ? c?.fillers ?? 0 : 0,
          falseStarts: done ? c?.falseStarts ?? 0 : 0,
          pauses: done ? c?.pauses ?? 0 : 0,
          removedSec: done ? c?.removedSec ?? 0 : 0,
          tookSec: Math.round(took),
        };
      });
    res.json(rows);
  });

  /**
   * What cutting the episodes cost, show by show: transcription, the AI
   * picks, the fade point, rendering and storage. Estimated from each file's
   * length and size, at the rates below; the section says so.
   */
  /**
   * What an event actually cost: a ledger the admin keeps (plans, top-ups,
   * charges, physical things like the award plaque), each line marked actual
   * or estimate. Saved whole, as one JSON list per event.
   */
  app.get("/api/admin/finance-actuals", requireAdmin, async (req, res) => {
    noStore(res);
    if ((req as any).studioHost) return res.status(403).json({ message: "Admins only." });
    // The platform's own running costs sit beside the events', under their own key.
    const key = req.query.scope === "platform" ? "platform" : String(Number(req.query.eventId) || (await storage.getFeaturedEvent()).id);
    const raw = await storage.getSetting(`finance_actuals:${key}`);
    let lines: unknown = null;
    try { lines = raw ? JSON.parse(raw) : null; } catch { lines = null; }
    res.json({ lines });
  });
  app.put("/api/admin/finance-actuals", requireAdmin, async (req, res) => {
    if ((req as any).studioHost) return res.status(403).json({ message: "Admins only." });
    const key = req.body?.scope === "platform" ? "platform" : String(Number(req.body?.eventId) || (await storage.getFeaturedEvent()).id);
    const raw = (Array.isArray(req.body?.lines) ? req.body.lines : []).slice(0, 200) as any[];
    // A bill's months (23 Dec): optional startMonth and endMonth, "YYYY-MM", both included. Blank or missing: every month.
    for (const l of raw) {
      for (const k of ["startMonth", "endMonth"] as const) {
        const v = String(l?.[k] ?? "").trim();
        if (v && !billMonthOf(v)) return res.status(400).json({ message: `${k} is a month like 2026-11.` });
      }
      const a = billMonthOf(l?.startMonth), z = billMonthOf(l?.endMonth);
      if (a && z && a > z) return res.status(400).json({ message: `"${String(l?.label ?? "")}" ends before it starts.` });
    }
    const lines = raw.map((l: any) => ({
      group: String(l?.group ?? "").slice(0, 60),
      label: String(l?.label ?? "").slice(0, 120),
      note: String(l?.note ?? "").slice(0, 300),
      amount: Math.round((Number(l?.amount) || 0) * 100) / 100,
      status: ["actual", "estimate", "enter"].includes(l?.status) ? l.status : "estimate",
      // The platform's bills are often shared with other work: the part that's ours, in percent.
      ...(l?.share != null && Number.isFinite(Number(l.share)) ? { share: Math.min(100, Math.max(0, Math.round(Number(l.share)))) } : {}),
      ...(billMonthOf(l?.startMonth) ? { startMonth: billMonthOf(l.startMonth) } : {}),
      ...(billMonthOf(l?.endMonth) ? { endMonth: billMonthOf(l.endMonth) } : {}),
    }));
    await storage.setSetting(`finance_actuals:${key}`, JSON.stringify(lines));
    res.json({ lines });
  });

  /** Money the owners put in: a hand-kept list, saved whole. */
  app.get("/api/admin/finance-contributions", requireAdmin, async (req, res) => {
    noStore(res);
    if ((req as any).studioHost) return res.status(403).json({ message: "Admins only." });
    let lines: unknown = [];
    try { lines = JSON.parse((await storage.getSetting("finance_contributions")) ?? "[]"); } catch { lines = []; }
    res.json({ lines });
  });
  app.put("/api/admin/finance-contributions", requireAdmin, async (req, res) => {
    if ((req as any).studioHost) return res.status(403).json({ message: "Admins only." });
    const lines = (Array.isArray(req.body?.lines) ? req.body.lines : []).slice(0, 500).map((l: any) => ({
      name: String(l?.name ?? "").slice(0, 120),
      date: /^\d{4}-\d{2}-\d{2}$/.test(String(l?.date ?? "")) ? String(l.date) : "",
      note: String(l?.note ?? "").slice(0, 300),
      amount: Math.round((Number(l?.amount) || 0) * 100) / 100,
    }));
    await storage.setSetting("finance_contributions", JSON.stringify(lines));
    res.json({ lines });
  });

  // Revenue: money that came in (sponsorships, plans, anything else), kept by
  // hand like the contributions. Until it's first saved it starts with the
  // sponsors who bought a package on the site, at the package price.
  const REVENUE_KINDS = ["Sponsorship", "Plans and credits", "Ads", "Other"];
  app.get("/api/admin/finance-revenue", requireAdmin, async (req, res) => {
    noStore(res);
    if ((req as any).studioHost) return res.status(403).json({ message: "Admins only." });
    const saved = await storage.getSetting("finance_revenue");
    if (saved != null) {
      let lines: unknown = [];
      try { lines = JSON.parse(saved); } catch { lines = []; }
      return res.json({ lines, kinds: REVENUE_KINDS });
    }
    const sponsors = (await storage.listSponsors(false)).filter((sp) => sp.packageId > 0);
    const lines: { source: string; kind: string; date: string; note: string; amount: number }[] = [];
    for (const ev of Array.from(new Set(sponsors.map((sp) => sp.eventId)))) {
      const pkgs = await storage.listSponsorPackages(ev);
      const shows = await storage.listShowSponsors(ev);
      for (const sp of sponsors.filter((x) => x.eventId === ev)) {
        const pkg = pkgs.find((p) => p.id === sp.packageId);
        if (!pkg || pkg.price <= 0) continue;
        const n = Math.max(1, shows.filter((x) => x.sponsorId === sp.id).length);
        lines.push({ source: sp.name, kind: "Sponsorship", date: sp.createdAt.slice(0, 10), note: n > 1 ? `${n} × ${pkg.name}, $${pkg.price.toLocaleString()} each` : pkg.name, amount: n * pkg.price });
      }
    }
    res.json({ lines, kinds: REVENUE_KINDS });
  });
  app.put("/api/admin/finance-revenue", requireAdmin, async (req, res) => {
    if ((req as any).studioHost) return res.status(403).json({ message: "Admins only." });
    const lines = (Array.isArray(req.body?.lines) ? req.body.lines : []).slice(0, 1000).map((l: any) => ({
      source: String(l?.source ?? "").slice(0, 120),
      kind: REVENUE_KINDS.includes(String(l?.kind)) ? String(l.kind) : "Other",
      date: /^\d{4}-\d{2}-\d{2}$/.test(String(l?.date ?? "")) ? String(l.date) : "",
      note: String(l?.note ?? "").slice(0, 300),
      amount: Math.round((Number(l?.amount) || 0) * 100) / 100,
    }));
    await storage.setSetting("finance_revenue", JSON.stringify(lines));
    res.json({ lines, kinds: REVENUE_KINDS });
  });

  // After-action reports. `scope` is "event:<id>" or "platform"; each author
  // has their own copy. Until someone saves, the written starting text (or an
  // empty template) is what comes back.
  const aarKey = (scope: string, author: string) => `aar:${scope}:${author}`;
  const aarScopeOk = (scope: string) => scope === "platform" || /^event:\d+$/.test(scope);
  const aarDefault = (scope: string, author: string): unknown => {
    if (scope === "platform") return PLATFORM_AAR;
    if (author === "claude") return scope === `event:${MARATHON_EVENT_ID}` ? SI_PRODUCER_EVENT_AAR : aarTemplate("Claude", "SI producer");
    return scope === `event:${MARATHON_EVENT_ID}` ? STAGE_MANAGER_EVENT_AAR : aarTemplate("Michael", "AI Stage Manager");
  };
  app.get("/api/admin/aar", requireAdmin, async (req, res) => {
    noStore(res);
    if ((req as any).studioHost) return res.status(403).json({ message: "Admins only." });
    const scope = String(req.query.scope ?? "");
    const author = String(req.query.author ?? "") === "michael" ? "michael" : "claude";
    if (!aarScopeOk(scope)) return res.status(400).json({ message: "Bad scope" });
    const raw = await storage.getSetting(aarKey(scope, author));
    let saved: unknown = null;
    try { saved = raw ? JSON.parse(raw) : null; } catch { saved = null; }
    res.json({ report: saved ?? aarDefault(scope, author), saved: !!saved });
  });
  app.put("/api/admin/aar", requireAdmin, async (req, res) => {
    if ((req as any).studioHost) return res.status(403).json({ message: "Admins only." });
    const scope = String(req.body?.scope ?? "");
    const author = String(req.body?.author ?? "") === "michael" ? "michael" : "claude";
    if (!aarScopeOk(scope)) return res.status(400).json({ message: "Bad scope" });
    const r = req.body?.report ?? {};
    const str = (v: unknown, n: number) => String(v ?? "").slice(0, n);
    const report = {
      author: str(r.author, 80),
      role: str(r.role, 80),
      written: str(r.written, 40),
      summary: str(r.summary, 3000),
      sections: (Array.isArray(r.sections) ? r.sections : []).slice(0, 30).map((sec: any) => ({
        id: str(sec?.id, 40),
        heading: str(sec?.heading, 160),
        prompt: str(sec?.prompt, 300),
        ...(sec?.perspective ? { perspective: str(sec.perspective, 60) } : {}),
        items: (Array.isArray(sec?.items) ? sec.items : []).slice(0, 60).map((i: unknown) => str(i, 1200)).filter(Boolean),
      })),
      ...(Array.isArray(r.actions)
        ? { actions: r.actions.slice(0, 60).map((a: any) => ({ what: str(a?.what, 300), owner: str(a?.owner, 80), when: str(a?.when, 80) })).filter((a: any) => a.what) }
        : {}),
    };
    await storage.setSetting(aarKey(scope, author), JSON.stringify(report));
    res.json({ report, saved: true });
  });

  app.get("/api/admin/production-costs", requireAdmin, async (req, res) => {
    noStore(res);
    const eventId = Number(req.query.eventId) || (await storage.getFeaturedEvent()).id;
    const R = { scribePerHour: 0.40, opusIn: 5 / 1e6, opusOut: 25 / 1e6, sonnetIn: 2 / 1e6, sonnetOut: 10 / 1e6, r2PerGbMonth: 0.015, wordsPerMin: 150, tokensPerWord: 1.35 };
    const signups = await storage.listSignups(eventId);
    const assets = await storage.listAllAssets();
    const byId = new Map(assets.map((a) => [a.id, a]));
    const idOf = (url: string) => Number(/\/api\/studio\/media\/(\d+)/.exec(url || "")?.[1] ?? 0);
    const clips = (await storage.listClips(0)).filter((c) => c.eventId === eventId);
    const groups = new Map<number, typeof clips>();
    for (const c of clips) groups.set(c.signupId ?? 0, [...(groups.get(c.signupId ?? 0) ?? []), c]);
    const shows = Array.from(groups.entries()).map(([signupId, list]) => {
      const sg = signups.find((x) => x.id === signupId);
      const clipAssets = list.flatMap((c) => [c.url, c.verticalUrl, c.squareUrl].map((u) => byId.get(idOf(u)))).filter(Boolean) as typeof assets;
      const original = byId.get(list[0]?.sourceAssetId ?? 0);
      const cut = byId.get(list[0]?.cutAssetId ?? 0);
      const minutes = (original?.durationSeconds ?? 0) / 60;
      const inTok = minutes * R.wordsPerMin * R.tokensPerWord + 1500;
      const faded = cut ? /fades at/.test(cut.label) : false;
      const gb = [...clipAssets, ...(cut ? [cut] : [])].reduce((n, a) => n + Number(a.sizeBytes || 0), 0) / 1073741824;
      const items = [
        { label: "Transcription", note: `ElevenLabs Scribe · ${Math.round(minutes)} min of audio, word timings and speakers`, cost: (minutes / 60) * R.scribePerHour },
        { label: "Clip picks", note: `Claude Opus 5 · reads the transcript, picks ${list.length} moments · ~${Math.round(inTok / 1000)}k tokens`, cost: inTok * R.opusIn + 4000 * R.opusOut },
        ...(faded ? [{ label: "Fade point", note: "Claude Sonnet 5 · finds the break to fade on", cost: 2500 * R.sonnetIn + 300 * R.sonnetOut }] : []),
        { label: "Rendering", note: `Broadcast cut and ${list.length * 3} clip files (vertical, square, wide) · on our VPS, no per-job charge`, cost: 0 },
        { label: "Storage", note: `${gb.toFixed(2)} GB on Cloudflare R2 · per month`, cost: gb * R.r2PerGbMonth },
      ];
      return {
        signupId, podcaster: sg?.hostName ?? "", show: (sg?.podcastName ?? "").trim(), onLineup: sg?.status !== "cancelled",
        episode: original?.label ?? "", episodeMinutes: Math.round(minutes), clips: list.length,
        cutLabel: cut?.label ?? "", items, total: items.reduce((n, i) => n + i.cost, 0),
      };
    }).sort((a, b) => b.total - a.total);
    res.json({ rates: R, shows, total: shows.reduce((n, s) => n + s.total, 0) });
  });

  app.post("/api/admin/discover/probe", requireAdmin, async (req, res) => {
    try {
      res.json(await probeIc(String(req.body?.path ?? ""), req.body?.body ?? {}));
    } catch (err: any) {
      res.status(err?.status ?? 500).json({ message: err?.message });
    }
  });

  /**
   * Postify is open to every podcaster as a beta: one episode each (an upload,
   * or "Make clips" on one of their recordings), up to an hour long. The event's
   * own slot recordings are clipped anyway and don't count. The test accounts
   * (POST_TESTERS) have no limit. Admins don't: an admin who's also a
   * podcaster (Riccoh) pays from their credits like anyone, or the balance
   * on their screen never moves. POSTIFY_BETA_EPISODES / POSTIFY_BETA_MAX_MIN adjust it.
   */
  const postTesters = () =>
    new Set((process.env.POST_TESTERS || "marineocsblog@gmail.com").split(",").map((e) => e.trim().toLowerCase()).filter(Boolean));
  const BETA_EPISODES = () => Number(process.env.POSTIFY_BETA_EPISODES || 1);
  const BETA_MAX_SEC = () => Number(process.env.POSTIFY_BETA_MAX_MIN || 90) * 60;
  async function postifyAllowance(email: string) {
    const e = email.trim().toLowerCase();
    const unlimited = postTesters().has(e);
    const used = (await storage.listRecordingsByEmail(e)).filter((r) => r.postifyBeta).length;
    const tokens = await storage.tokenBalance(e);
    const sub = await storage.getSubscription(e);
    const active = sub && ["active", "trialing"].includes(sub.status) ? sub : undefined;
    const extraCents = active ? await storage.overageCentsSince(e, active.periodStart || active.createdAt) : 0;
    return { unlimited, used, tokens, sub: active, extraCents, limit: BETA_EPISODES(), maxMinutes: Math.round(BETA_MAX_SEC() / 60), left: unlimited ? Infinity : Math.max(0, BETA_EPISODES() - used) };
  }
  /** Clips an episode makes for this person: Pro 6, everyone else 4. */
  async function clipsFor(email: string): Promise<number> {
    const sub = await storage.getSubscription(email.trim().toLowerCase());
    const plan = sub && ["active", "trialing"].includes(sub.status) ? planOf(sub.plan) : undefined;
    return plan?.clipsPerEpisode ?? 4;
  }
  /** Every episode is cut in all three shapes now; only the caption style (and music) are theirs to pick. */
  const allShapes = (o: ReturnType<typeof parseClipOptions>) => ({ ...o, formats: [...CLIP_FORMATS] });
  const NEED_CREDITS = "Your free beta episode is used. Pick a plan on the Pōstify page to keep going.";
  const OVER_LIMIT = "That would go past your limit on extra credits this month. Raise it under Plan, or wait for next month's credits.";
  /**
   * How an episode gets paid for: free (the beta episode or a tester), from
   * their credits, with extra credits on a plan (reported to Stripe, billed
   * at the end of the month, up to the limit they set), or not at all.
   * Taken when it's queued, once per recording (the ledger ref is the
   * recording), so "Try again" after a failure costs nothing more.
   */
  async function payForEpisode(email: string, rec: { id: number; title: string }, allowance: Awaited<ReturnType<typeof postifyAllowance>>, credits: number): Promise<"free" | "paid" | "no" | "limit"> {
    if (allowance.unlimited || allowance.left > 0) return "free";
    return chargeCredits(email, allowance, credits, `episode:${rec.id}`, `Pōstify: ${rec.title || "episode"}`);
  }

  /**
   * Take credits once per ref: from the balance, then as extras on their plan up to their limit.
   * The check and the ledger row are one locked step (storage.spendTokens), so two at once can't
   * go below zero. Out of credits afterwards, or refused: the out-of-credits alert (once a month).
   */
  async function chargeCredits(email: string, allowance: Awaited<ReturnType<typeof postifyAllowance>>, credits: number, ref: string, why: string): Promise<"free" | "paid" | "no" | "limit"> {
    if (allowance.unlimited) return "free";
    const sub = allowance.sub;
    const plan = sub ? planOf(sub.plan) : undefined;
    const r = await storage.spendTokens({
      email, credits, ref, reason: why,
      short: async (balance) => {
        // Extras are monthly-only (Stripe bills the meter with a monthly plan); yearly tops up with packs.
        if (!sub || !plan || !sub.customerId || sub.interval === "year") return "no";
        // A free trial (Founding Members) uses its own credits only: nothing is billed before the first payment.
        if (sub.status === "trialing") return "no";
        const extra = credits - Math.max(0, balance);
        const extraCents = extra * plan.overageCents;
        if (allowance.extraCents + extraCents > sub.overageCapCents) return "limit";
        await reportExtraCredits({ customerId: sub.customerId, credits: extra, identifier: `${ref}:${email}` });
        return { overage: extra, overageCents: extraCents };
      },
    });
    if (r.result === "dup") return "paid";
    if (r.result === "paid" && r.balance > 0) return "paid";
    await outOfCredits(email);
    return r.result;
  }
  /** A monthly plan with room left under their limit: the next episode goes on the bill, so nothing waits. */
  setExtrasRoom(async (email) => {
    const a = await postifyAllowance(email);
    const plan = a.sub ? planOf(a.sub.plan) : undefined;
    if (!a.sub || !plan || !a.sub.customerId || a.sub.interval === "year" || a.sub.status === "trialing") return false;
    return a.extraCents + plan.overageCents <= a.sub.overageCapCents;
  });
  /** Out of credits on a plan isn't "your free episode is used": the way on is a pack or a bigger plan. */
  const needCredits = (a: Awaited<ReturnType<typeof postifyAllowance>>) =>
    a.sub ? "You're out of Pōstify credits. Add a credit pack or move up a plan to keep going." : NEED_CREDITS;

  /**
   * The credits a plan's invoice brings: a yearly plan's year of credits comes the day it's paid. A free trial (Founding
   * Members, code ALEX) gets one month's, so a Pro trial starts with 90, not a quarter's 270; the full period's come with
   * the first paid invoice. The "you're on Pro" message after checkout says this same number.
   */
  const planCreditsNow = (state: Pick<PlanState, "status" | "interval">, monthly: number): number =>
    monthly * (state.status === "trialing" ? 1 : state.interval === "year" ? 12 : state.interval === "quarter" ? 3 : 1);

  /** Keep our copy of a subscription current, and give the credits for each paid month once. */
  async function syncPlan(state: PlanState, invoiceId?: string): Promise<void> {
    const existing = await storage.getSubscription(state.email);
    await storage.upsertSubscription({
      email: state.email, plan: state.plan, interval: state.interval, status: state.status, customerId: state.customerId, subscriptionId: state.subscriptionId,
      periodStart: state.periodStart, periodEnd: state.periodEnd, overageCapCents: existing?.overageCapCents ?? DEFAULT_OVERAGE_CAP_CENTS,
    });
    const inv = invoiceId || state.latestInvoice;
    const plan = planOf(state.plan);
    if (inv && plan && ["active", "trialing"].includes(state.status)) {
      const credits = planCreditsNow(state, plan.credits);
      await storage.addTokens({ email: state.email, delta: credits, reason: `${plan.name} ${state.interval === "year" ? "yearly" : state.interval === "quarter" ? "quarterly" : "monthly"}: ${credits} credits`, ref: `plan:${inv}` });
    }
  }
  const ADDON_ON = ["active", "trialing", "past_due", "comped"];
  const productionFlag = async (email: string): Promise<{ on?: boolean; via?: string }> => {
    try { return JSON.parse((await storage.getSetting(`package:${email}`)) ?? "{}"); } catch { return {}; }
  };
  /**
   * Production on means the post-production package is on for them; off when the subscription stops. Switching it off only
   * undoes what an add-on switched on: a package an admin turned on (Admin → package, no `via`) stays on.
   */
  async function applyProduction(a: { email: string; addon: string; status: string }): Promise<void> {
    if (a.addon !== "production") return;
    const email = a.email.trim().toLowerCase();
    const on = ADDON_ON.includes(a.status);
    if (!on) {
      const flag = await productionFlag(email);
      if (flag.on && flag.via !== "production add-on") { console.log(`Production stays on for ${email}: an admin switched it on, not the add-on`); return; }
    }
    await storage.setSetting(`package:${email}`, JSON.stringify({ on, at: new Date().toISOString(), via: "production add-on" }));
  }
  /**
   * A Stripe add-on update, kept unless it's an older subscription ending: that never switches off the one on file
   * (a newer subscription, Production bundled with Pro, or a comp).
   */
  async function takeAddonEvent(a: AddonState): Promise<void> {
    const have = await storage.getAddon(a.email, a.addon);
    if (have && ADDON_ON.includes(have.status) && have.subscriptionId !== a.subscriptionId && !ADDON_ON.includes(a.status)) {
      console.log(`Stripe: ${a.addon} ${a.subscriptionId} (${a.status}) for ${a.email} left alone; ${have.subscriptionId || "a comp"} is the one on file`);
      return;
    }
    await storage.upsertAddon(a);
    await applyProduction(a);
  }
  /**
   * Production for one host: on (the package flag), how (bought on its own, bundled with Pro, or a comp/admin switch, which has
   * no Stripe subscription to manage), and whether they can add it now: a paid Pro that's running and no Production by any path.
   */
  async function productionFor(email: string, sub: { plan: string; status: string; subscriptionId: string; customerId: string } | undefined) {
    const on = !!(await productionFlag(email)).on;
    const row = await storage.getAddon(email, "production");
    const rowOn = !!row && ADDON_ON.includes(row.status);
    const paid = rowOn && row!.status !== "comped" && /^sub_/.test(row!.subscriptionId);
    const via: "addon" | "package" | "comp" | null = !on ? null : paid ? (sub?.subscriptionId && row!.subscriptionId === sub.subscriptionId ? "package" : "addon") : "comp";
    const paidPro = !!sub && sub.plan === "pro" && ["active", "trialing", "past_due"].includes(sub.status) && !isCompPlan(sub);
    return { on, via, canAdd: !on && !rowOn && paidPro && stripeReady(), paidPro, rowOn, comp: !!sub && isCompPlan(sub) };
  }
  /**
   * Pro ended (cancelled, lapsed, or no longer Pro): a Production bought on its own stops at the end of the period they paid for
   * (Andrew, 19 Dec). Pro back on undoes a stop we made. Production bundled with Pro, a comp or an admin switch is never touched.
   */
  async function productionFollowsPro(obj: any, state: PlanState, deleted: boolean, wasPro: boolean): Promise<void> {
    // Only a plan that is or was Pro: a Scale host's Production (bought before 19 Dec's Pro check) is never stopped by this.
    if (!wasPro) return;
    const row = await storage.getAddon(state.email, "production");
    if (!row || !/^sub_/.test(row.subscriptionId) || row.subscriptionId === state.subscriptionId || !["active", "trialing", "past_due"].includes(row.status)) return;
    const ended = deleted || state.plan !== "pro" || obj?.cancel_at_period_end === true || ["canceled", "unpaid", "incomplete_expired"].includes(state.status);
    const back = !ended && ["active", "trialing", "past_due"].includes(state.status);
    if (!ended && !back) return;
    const r = await setProductionEndsWithPro(row.subscriptionId, ended);
    if (r.did === "none") return;
    const until = r.periodEnd ? r.periodEnd.slice(0, 10) : "the end of its period";
    console.log(r.did === "set"
      ? `Production for ${state.email} ends ${until} because Pro ended (${state.subscriptionId}; Production ${row.subscriptionId} set to cancel at period end, no refund)`
      : `Production for ${state.email} carries on: Pro is back (${state.subscriptionId}; Production ${row.subscriptionId} no longer cancels)`);
    await storage.setSetting(`production:with-pro:${state.email}`, JSON.stringify({ did: r.did, until: r.periodEnd, plan: state.subscriptionId, production: row.subscriptionId, at: new Date().toISOString() }));
  }
  async function canPost(_email: string): Promise<boolean> {
    return true;
  }
  app.get("/api/host/features", requireHostSession, async (req, res) => {
    noStore(res);
    const a = await postifyAllowance(getSessionEmail(req) ?? "");
    const plan = a.sub ? planOf(a.sub.plan) : undefined;
    const nextCredits = a.sub ? await nextCreditsAt(a.sub) : null;
    const prod = await productionFor((getSessionEmail(req) ?? "").trim().toLowerCase(), a.sub);
    res.json({
      // Plan & billing's Production row and the Intro & outro card: Add Production shows only when canAdd; Manage only for addon/package.
      production: { on: prod.on, via: prod.via, canAdd: prod.canAdd },
      post: true,
      beta: { unlimited: a.unlimited, used: a.used, limit: a.limit, left: a.unlimited ? null : a.left, maxMinutes: a.maxMinutes, tokens: a.tokens, payments: stripeReady() },
      plan: a.sub && plan ? (() => {
        const comp = isCompPlan(a.sub);
        // extras: whether going past the balance can be billed (a monthly paid plan, not a trial); off = hide the limit and "$x of $y".
        const extras = !comp && a.sub.interval !== "year" && a.sub.status !== "trialing";
        return { key: plan.key, name: plan.name, comp, extras, interval: a.sub.interval, credits: plan.credits, overageCents: plan.overageCents, capCents: extras ? a.sub.overageCapCents : 0, extraCents: a.extraCents, periodEnd: a.sub.periodEnd, status: a.sub.status, nextCreditsAt: nextCredits };
      })() : await pastDuePlan((getSessionEmail(req) ?? "").trim().toLowerCase()), // the last payment failed: still their plan
    });
  });

  // ---- Pōstify plans: Stripe subscriptions -------------------------------------

  const originOf = (req: any) => (process.env.PUBLIC_ORIGIN || `${req.protocol}://${req.get("host")}`).replace(/\/+$/, "");

  app.post("/api/host/plan/checkout", requireHostSession, async (req, res) => {
    const email = (getSessionEmail(req) ?? "").trim().toLowerCase();
    if (!stripeReady()) return res.status(503).json({ message: "Payments aren't switched on yet. Try again soon." });
    const key = String(req.body?.plan ?? "");
    if (!planOf(key)) return res.status(400).json({ message: "Which plan?" });
    const sub = await storage.getSubscription(email);
    // A code ("Have a code?", shared/promoCodes.ts): new plans only, one use per account, the plan alone, Stripe's trial.
    // code: false in the answer tells the page to forget a code that can't be used, so the next click checks out without it.
    const promo = String(req.body?.code ?? "").trim() ? await codeForCheckout(email, req.body.code, sub) : null;
    if (promo && !promo.ok) return res.status(promo.status).json({ message: promo.message, code: false });
    if (sub && ["active", "trialing", "past_due"].includes(sub.status)) return res.status(409).json({ message: "You already have a plan. Change it under Manage billing." });
    try {
      const asked = (Array.isArray(req.body?.addons) ? req.body.addons : []).map(String).filter((a: string) => a in ADDONS) as AddonKey[];
      if (promo?.ok && asked.length) return res.status(409).json({ message: `The ${promo.promo.trialDays} days free is for the plan on its own. Uncheck the add-on to use code ${promo.promo.code}, and add it once your plan starts.` });
      // Never twice: an add-on they already pay for stays where it is.
      const addons: AddonKey[] = [];
      for (const a of asked) { const have = await storage.getAddon(email, a); if (!(have && ["active", "trialing", "past_due", "comped"].includes(have.status))) addons.push(a); }
      const want = key === "pro" ? addons : addons.filter((x) => x !== ("production" as AddonKey));
      const trial = promo?.ok ? { trialDays: promo.promo.trialDays, cohort: promo.promo.cohort, expiresAt: promoCheckoutExpiry(promo.promo) } : {};
      const url = await createPlanCheckout({ email, plan: key as PlanKey, interval: req.body?.interval === "year" ? "year" : "month", origin: originOf(req), customerId: sub?.customerId || undefined, addons: want, ...trial });
      if (promo?.ok) notePromoCheckout(promo.promo, key, req);
      res.json({ url });
    } catch (err: any) {
      console.error("Plan checkout failed:", err?.message);
      res.status(502).json({ message: "Checkout didn't open. Try again in a moment." });
    }
  });

  /** Back from Stripe: read the subscription from Stripe itself, and give the first month's credits (once). */
  app.post("/api/host/plan/confirm", requireHostSession, async (req, res) => {
    noStore(res);
    const email = (getSessionEmail(req) ?? "").trim().toLowerCase();
    try {
      const state = await readPlanSession(String(req.body?.sessionId ?? ""));
      if (!state || state.email !== email) return res.status(404).json({ message: "We couldn't find that subscription." });
      await syncPlan(state);
      await ensureExtraItem(state.subscriptionId, state.plan, state.interval).catch((e: any) => console.error("Extra-credits item failed:", e?.message));
      for (const a of await readPlanSessionAddons(String(req.body?.sessionId ?? "")).catch(() => [])) { await storage.upsertAddon(a); await applyProduction(a); }
      // Older checkouts (before 17 Nov, afternoon): Production was its own subscription on the same card, made here once.
      try {
        const meta = await readSessionMeta(String(req.body?.sessionId ?? ""));
        const haveProd = await storage.getAddon(email, "production" as AddonKey);
        if (meta.production === "1" && state.plan === "pro" && !(haveProd && ["active", "trialing", "past_due", "comped"].includes(haveProd.status))) {
          const prod = await createProductionSubscription({ email, customerId: state.customerId, planSubscriptionId: state.subscriptionId });
          if (prod) { await storage.upsertAddon(prod); await applyProduction(prod); }
        }
      } catch (err: any) { console.error("Production subscription failed:", err?.message); }
      const plan = planOf(state.plan)!;
      res.json({ plan: `${plan.name}${state.interval === "year" ? " (yearly)" : state.interval === "quarter" ? " (every 3 months)" : ""}`, credits: planCreditsNow(state, plan.credits), balance: await storage.tokenBalance(email) });
    } catch (err: any) {
      console.error("Plan confirm failed:", err?.message);
      res.status(502).json({ message: "We couldn't check that just now. Refresh in a moment." });
    }
  });

  // ---- Add-ons (Discovery Pro) ---------------------------------------------------

  app.post("/api/host/addon/checkout", requireHostSession, async (req, res) => {
    const email = (getSessionEmail(req) ?? "").trim().toLowerCase();
    if (!stripeReady()) return res.status(503).json({ message: "Payments aren't switched on yet. Try again soon." });
    const addon = String(req.body?.addon ?? "") as AddonKey;
    if (!(addon in ADDONS)) return res.status(400).json({ message: "Which add-on?" });
    const have = await storage.getAddon(email, addon);
    const plan = await storage.getSubscription(email);
    if (addon === "production") {
      // Production is for a paid Pro, bought once: never a second time by any path (add-on, bundled with Pro, comp or admin).
      const prod = await productionFor(email, plan);
      if (prod.on || prod.rowOn) return res.status(409).json({ message: "You already have Production." });
      if (prod.comp) return res.status(409).json({ message: "Your Pro plan is a gift, so we switch Production on for you. Ask Alex for it." });
      if (!prod.paidPro) return res.status(409).json({ message: "Production comes with Pro." });
    }
    if (have && ["active", "trialing", "past_due"].includes(have.status)) return res.status(409).json({ message: "You already have it. Manage it under Manage billing." });
    try {
      res.json({ url: await createAddonCheckout({ email, addon, origin: originOf(req), customerId: have?.customerId || plan?.customerId || undefined }) });
    } catch (err: any) {
      console.error("Add-on checkout failed:", err?.message);
      res.status(502).json({ message: "Checkout didn't open. Try again in a moment." });
    }
  });

  // ---- Pay links: a plan, made for one person, that opens its own checkout when they click it ----------
  // Stripe's own checkout links die after a day. This one is signed with SESSION_SECRET (nothing stored) and makes a fresh
  // checkout each time it's opened, for 30 days. The payment attaches to the email it was made for.
  const payLinkSig = (body: string) => crypto.createHmac("sha256", process.env.SESSION_SECRET || "mv-pay").update(`pay:${body}`).digest("base64url").slice(0, 32);
  app.post("/api/admin/pay-link", requireAdmin, async (req, res) => {
    const email = String(req.body?.email ?? "").trim().toLowerCase();
    const plan = String(req.body?.plan ?? "pro");
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || !planOf(plan)) return res.status(400).json({ message: "An email and a plan." });
    const body = Buffer.from(JSON.stringify({ e: email, p: plan, x: req.body?.production ? 1 : 0, t: Date.now() + 30 * 86_400_000 })).toString("base64url");
    res.json({ url: `${originOf(req)}/api/pay/${body}.${payLinkSig(body)}` });
  });
  app.get("/api/pay/:t", async (req, res) => {
    try {
      const [body, sig] = String(req.params.t).split(".");
      if (!body || !sig || payLinkSig(body) !== sig) return res.status(404).send("That link isn't valid. Ask us for a new one.");
      const v = JSON.parse(Buffer.from(body, "base64url").toString()) as { e: string; p: string; x: number; t: number };
      if (Date.now() > v.t) return res.status(410).send("That link has expired. Ask us for a new one.");
      if (!stripeReady()) return res.status(503).send("Payments aren't switched on yet. Try again soon.");
      const sub = await storage.getSubscription(v.e);
      const url = await createPlanCheckout({ email: v.e, plan: v.p as PlanKey, origin: originOf(req), customerId: sub?.customerId || undefined, addons: v.x ? (["production"] as AddonKey[]) : [] });
      res.redirect(303, url);
    } catch (err: any) {
      console.error("Pay link failed:", err?.message);
      res.status(502).send("The payment page didn't open. Try again in a moment, or reply to our email.");
    }
  });

  app.post("/api/host/addon/confirm", requireHostSession, async (req, res) => {
    noStore(res);
    const email = (getSessionEmail(req) ?? "").trim().toLowerCase();
    try {
      const state = await readAddonSession(String(req.body?.sessionId ?? ""));
      if (!state || state.email !== email) return res.status(404).json({ message: "We couldn't find that subscription." });
      await takeAddonEvent(state);
      res.json({ addon: ADDONS[state.addon].name, on: ADDON_ON.includes(state.status) });
    } catch (err: any) {
      console.error("Add-on confirm failed:", err?.message);
      res.status(502).json({ message: "We couldn't check that just now. Refresh in a moment." });
    }
  });

  /**
   * An admin gives someone an add-on free ("comped": no Stripe subscription),
   * or takes it back. A paid subscription is never overwritten.
   */
  app.post("/api/admin/addons/grant", requireAdmin, async (req, res) => {
    const email = String(req.body?.email ?? "").trim().toLowerCase();
    const addon = String(req.body?.addon ?? "") as AddonKey;
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || !(addon in ADDONS)) return res.status(400).json({ message: "An email and an add-on." });
    const have = await storage.getAddon(email, addon);
    if (have?.subscriptionId && ["active", "trialing", "past_due"].includes(have.status)) return res.status(409).json({ message: "They pay for it already." });
    const on = req.body?.on !== false;
    const row = await storage.upsertAddon({ email, addon, status: on ? "comped" : "canceled", customerId: have?.customerId ?? "", subscriptionId: "", periodEnd: "" });
    await applyProduction({ email, addon, status: row.status });
    console.log(`Admin ${getAdminEmail(req)} ${on ? "gave" : "took back"} ${addon} for ${email}`);
    res.json(row);
  });

  /** Their limit on extra credits a month. */
  app.post("/api/host/plan/cap", requireHostSession, async (req, res) => {
    const email = (getSessionEmail(req) ?? "").trim().toLowerCase();
    const capCents = Number(req.body?.capCents);
    if (!(OVERAGE_CAP_CHOICES as readonly number[]).includes(capCents)) return res.status(400).json({ message: "Pick one of the limits." });
    const sub = await storage.getSubscription(email);
    if (!sub) return res.status(404).json({ message: "No plan yet." });
    // A gifted plan has no card, so extras can't be billed: its limit stays at none (26 Nov, WorkReady360 showed "$0 of $10").
    if (isCompPlan(sub)) return res.status(400).json({ message: "Your plan is a gift, so there are no extra credits to limit. Add a credit pack if you run out." });
    await storage.upsertSubscription({ email, overageCapCents: capCents });
    res.json({ capCents });
  });

  /** Stripe's billing page: card, plan, invoices, cancel. */
  app.post("/api/host/plan/portal", requireHostSession, async (req, res) => {
    const email = (getSessionEmail(req) ?? "").trim().toLowerCase();
    const sub = await storage.getSubscription(email);
    const addon = (await storage.getAddon(email, "discovery")) ?? (await storage.getAddon(email, "verified"));
    const customerId = sub?.customerId || addon?.customerId;
    if (!customerId) return res.status(404).json({ message: "No plan yet." });
    try {
      res.json({ url: await billingPortal(customerId, `${originOf(req)}/host/dashboard/billing`) });
    } catch (err: any) {
      console.error("Billing portal failed:", err?.message);
      res.status(502).json({ message: "The billing page didn't open. Try again in a moment." });
    }
  });

  // ---- Pōstify tokens: Stripe Checkout ---------------------------------------

  /**
   * Where Stripe's back arrow should land: the page they bought from (body.returnTo, else the Referer), a path on our
   * own site only (never another host, never "//"), else the Pōstify page. Andrew, 26 Nov: Back went to /pricing.
   */
  const backPathOf = (req: any, origin: string): string => {
    const pick = (raw: unknown): string => {
      const v = String(raw ?? "").trim();
      if (!v) return "";
      try {
        const u = new URL(v, origin);
        if (u.origin !== new URL(origin).origin || u.pathname.startsWith("//") || u.pathname.startsWith("/api/")) return "";
        u.searchParams.delete("paid");
        const path = `${u.pathname}${u.search}`;
        return path.length <= 300 ? path : "";
      } catch { return ""; }
    };
    return pick(req.body?.returnTo) || pick(req.get("referer")) || "/host/dashboard/postify";
  };
  app.post("/api/host/tokens/checkout", requireHostSession, async (req, res) => {
    const email = (getSessionEmail(req) ?? "").trim().toLowerCase();
    if (!stripeReady()) return res.status(503).json({ message: "Payments aren't switched on yet. Try again soon." });
    const origin = (process.env.PUBLIC_ORIGIN || `${req.protocol}://${req.get("host")}`).replace(/\/+$/, "");
    try {
      res.json({ url: await createTokenCheckout({ email, pack: String(req.body?.pack ?? ""), origin, back: backPathOf(req, origin) }) });
    } catch (err: any) {
      console.error("Stripe checkout failed:", err?.message);
      res.status(502).json({ message: "Checkout didn't open. Try again in a moment." });
    }
  });

  /** Back from Stripe: read the session from Stripe itself and credit it (once). */
  app.post("/api/host/tokens/confirm", requireHostSession, async (req, res) => {
    noStore(res);
    const email = (getSessionEmail(req) ?? "").trim().toLowerCase();
    try {
      const paid = await readPaidSession(String(req.body?.sessionId ?? ""));
      if (!paid || paid.email !== email) return res.status(404).json({ message: "We couldn't find that payment." });
      const credited = await storage.addTokens({ email, delta: paid.tokens, reason: `Bought ${paid.tokens} credits`, ref: `stripe:${paid.sessionId}` });
      res.json({ credited, tokens: paid.tokens, balance: await storage.tokenBalance(email) });
    } catch (err: any) {
      console.error("Stripe confirm failed:", err?.message);
      res.status(502).json({ message: "We couldn't check that payment just now. Refresh in a moment." });
    }
  });

  /**
   * Stripe tells us: a one-off purchase (someone who closed the tab before
   * coming back), a plan's month paid (its credits), and a plan changed or
   * cancelled. Every credit grant has a ref, so a repeat is a no-op.
   */
  app.post("/api/webhooks/stripe", async (req, res) => {
    const raw = (req as any).rawBody as Buffer | undefined;
    const event = verifyWebhook(raw, req.get("stripe-signature") ?? "");
    if (!event) {
      // Which check failed, so a 401 in Stripe's delivery log says what to fix. Never the secret itself.
      const why = webhookProblem(raw, req.get("stripe-signature") ?? "");
      console.error("Stripe webhook refused:", why);
      return res.status(401).json({ message: `Unsigned: ${why}.` });
    }
    try {
      const paid = paidFromEvent(event);
      if (paid) await storage.addTokens({ email: paid.email, delta: paid.tokens, reason: `Bought ${paid.tokens} credits`, ref: `stripe:${paid.sessionId}` });
      const obj = event.data?.object;
      if (event.type === "invoice.paid" && obj?.subscription && ["subscription_create", "subscription_cycle", "subscription_update"].includes(obj.billing_reason)) {
        const state = await readSubscription(String(obj.subscription));
        if (state) await syncPlan(state, String(obj.id));
      }
      if (event.type === "customer.subscription.created" || event.type === "customer.subscription.updated") await noteFoundingTrial(obj).catch((e: any) => console.error("Founding mark failed:", e?.message));
      if (event.type === "customer.subscription.created") {
        const st = planStateFrom(obj);
        if (st) await ensureExtraItem(st.subscriptionId, st.plan, st.interval).catch((e: any) => console.error("Extra-credits item failed:", e?.message));
      }
      if (event.type.startsWith("customer.subscription.")) {
        const addon = addonStateFrom(obj);
        if (addon) await takeAddonEvent(addon);
        for (const a of bundledAddonStatesFrom(obj)) await takeAddonEvent(a);
      }
      if (event.type === "customer.subscription.updated" || event.type === "customer.subscription.deleted" || event.type === "customer.subscription.created") {
        const state = planStateFrom(obj);
        if (state) {
          const existing = await storage.getSubscription(state.email);
          await storage.upsertSubscription({
            email: state.email, plan: state.plan, interval: state.interval, status: state.status, customerId: state.customerId, subscriptionId: state.subscriptionId,
            periodStart: state.periodStart, periodEnd: state.periodEnd, overageCapCents: existing?.overageCapCents ?? DEFAULT_OVERAGE_CAP_CENTS,
          });
          // Left Pro: "Also record each person's camera" is unticked, so coming back starts without it.
          await forgetCameras(state.email).catch((e: any) => console.warn("[tracks] camera box not cleared:", e?.message));
          // Pro ended or came back: a Production bought on its own follows it, at the end of its own paid period.
          // Last, so a Stripe hiccup here only repeats this (Stripe retries; every step above is an upsert).
          await productionFollowsPro(obj, state, event.type === "customer.subscription.deleted", existing?.plan === "pro" || state.plan === "pro");
        }
      }
    } catch (err: any) {
      // Stripe retries a non-2xx; worth it, since this is where credits come from.
      console.error("Stripe webhook failed:", err?.message);
      return res.status(500).json({ message: "Try again." });
    }
    res.json({ received: true });
  });

  /**
   * Upload an episode and get clips back. The file has already gone straight
   * to storage (/api/host/assets/upload-url); this files it as a recording and
   * queues it, so it shows up in Postify like a studio session.
   */
  app.post("/api/host/uploads/clip", requireHostSession, async (req, res) => {
    const email = (getSessionEmail(req) ?? "").trim().toLowerCase();
    if (!(await canPost(email))) return res.status(403).json({ message: "This isn't switched on for your account yet." });
    const storageKey = String(req.body?.storageKey ?? "");
    if (!/^show-assets\/[\w.-]+$/.test(storageKey)) return res.status(400).json({ message: "That upload didn't come through." });
    const durationSec = Math.max(0, Number(req.body?.durationSec) || 0);
    if (durationSec > 3 * 3600) return res.status(400).json({ message: "Episodes up to three hours, please." });
    const allowance = await postifyAllowance(email);
    if (!allowance.unlimited && durationSec > BETA_MAX_SEC()) return res.status(400).json({ message: `The beta takes episodes up to ${allowance.maxMinutes} minutes.` });
    // A few in flight at once is plenty; this spends real money per minute.
    const mine = await storage.listRecordingsByEmail(email);
    if (mine.filter((r) => r.clipStatus === "queued" || r.clipStatus === "running").length >= 3) {
      return res.status(429).json({ message: "You have three episodes being clipped already. Try again when one finishes." });
    }
    const title = String(req.body?.title ?? "").trim().slice(0, 140) || String(req.body?.fileName ?? "Episode").replace(/\.[a-z0-9]+$/i, "").slice(0, 140);
    const free = allowance.unlimited || allowance.left > 0;
    // A paid one is filed unqueued and only queued once the credits are taken, so the worker never clips one for free.
    const rec = await storage.createUploadedRecording({ email, title, storageKey, durationSec, sizeBytes: Number(req.body?.sizeBytes) || 0, free, ...(free ? {} : { queue: false }) });
    if (!free) {
      let paid;
      try {
        paid = await payForEpisode(email, rec, allowance, episodeCredits(allShapes(parseClipOptions(req.body?.options)), durationSec > 0 && durationSec <= SHORT_VIDEO_SEC ? 1 : await clipsFor(email)));
      } catch (err: any) {
        console.error("Charging an uploaded episode failed:", err?.message);
        return res.status(502).json({ message: "We couldn't record the extra credits with Stripe just now. Your episode is in your Library; start it from there in a moment.", id: rec.id });
      }
      // Kept in the Library, just not clipped: they can start it once they have credits.
      if (paid === "no" || paid === "limit") return res.status(402).json({ message: paid === "limit" ? OVER_LIMIT : needCredits(allowance), id: rec.id });
      await storage.setClipStatus(rec.id, "queued", "");
    }
    res.status(201).json({ id: rec.id });
  });

  /**
   * Upload a video to Recordings: filed, not clipped, and free. It's then an
   * ordinary recording — download it, post it, or open it in Pōstify.
   */
  app.post("/api/host/uploads/recording", requireHostSession, async (req, res) => {
    const email = (getSessionEmail(req) ?? "").trim().toLowerCase();
    const storageKey = String(req.body?.storageKey ?? "");
    if (!/^show-assets\/[\w.-]+$/.test(storageKey)) return res.status(400).json({ message: "That upload didn't come through." });
    const durationSec = Math.max(0, Number(req.body?.durationSec) || 0);
    const title = String(req.body?.title ?? "").trim().slice(0, 140) || String(req.body?.fileName ?? "Video").replace(/\.[a-z0-9]+$/i, "").slice(0, 140);
    const rec = await storage.createUploadedRecording({ email, title, storageKey, durationSec, sizeBytes: Number(req.body?.sizeBytes) || 0, free: false, queue: false });
    res.status(201).json({ id: rec.id });
  });

  /**
   * "Add music" (or take it off): the last step of Pōstify. The clips' files
   * from before any music are kept, so changing the track mixes from those
   * rather than stacking a second track on the first.
   */
  app.post("/api/host/recordings/:id/music", requireHostSession, async (req, res) => {
    const email = (getSessionEmail(req) ?? "").trim().toLowerCase();
    const rec = await storage.getRecording(Number(req.params.id));
    if (!rec || rec.email.trim().toLowerCase() !== email) return res.status(404).json({ message: "No such recording." });
    if (rec.clipStatus !== "done") return res.status(409).json({ message: "The clips aren't ready yet." });
    const mix = parseMusicMix(rec.musicMix);
    if (mix && (mix.status === "queued" || mix.status === "running")) return res.status(409).json({ message: "Music is being added right now." });
    const key = String(req.body?.key ?? "");
    const clipRows = await storage.listClips(rec.id);
    // Before any music: what's there now, unless a track is already mixed in.
    const orig = mix?.orig ?? Object.fromEntries(clipRows.map((c) => [String(c.id), { url: c.url, verticalUrl: c.verticalUrl, squareUrl: c.squareUrl }]));
    const now = new Date().toISOString();
    if (!key) {
      // No music: put the originals back if a track was mixed in.
      if (mix?.status === "done" && mix.orig) {
        for (const c of clipRows) {
          const o = mix.orig[String(c.id)];
          if (o) await storage.updateClip(c.id, o);
        }
      }
      await storage.setMusicMix(rec.id, JSON.stringify({ key: "", status: "skipped", at: now, orig }));
      return res.json({ ok: true });
    }
    const track = await storage.getMusic(key);
    if (!track?.url) return res.status(404).json({ message: "No such track." });
    await storage.setMusicMix(rec.id, JSON.stringify({ key, status: "queued", at: now, orig }));
    res.json({ ok: true });
  });
  app.post("/api/agent/music-jobs/:id/done", requireAgent, async (req, res) => {
    const rec = await storage.getRecording(Number(req.params.id));
    const mix = rec ? parseMusicMix(rec.musicMix) : null;
    if (!rec || !mix) return res.status(404).json({ message: "No such job." });
    const mine = new Set((await storage.listClips(rec.id)).map((c) => c.id));
    for (const c of (Array.isArray(req.body?.clips) ? req.body.clips : []) as { id: number; url: string; verticalUrl: string; squareUrl: string }[]) {
      if (mine.has(Number(c.id))) await storage.updateClip(Number(c.id), { url: String(c.url ?? ""), verticalUrl: String(c.verticalUrl ?? ""), squareUrl: String(c.squareUrl ?? "") });
    }
    await storage.setMusicMix(rec.id, JSON.stringify({ ...mix, status: "done", at: new Date().toISOString() }));
    res.json({ ok: true });
  });
  app.post("/api/agent/music-jobs/:id/failed", requireAgent, async (req, res) => {
    const rec = await storage.getRecording(Number(req.params.id));
    const mix = rec ? parseMusicMix(rec.musicMix) : null;
    if (rec && mix) await storage.setMusicMix(rec.id, JSON.stringify({ ...mix, status: "failed", error: String(req.body?.error ?? "").slice(0, 300) }));
    res.json({ ok: true });
  });

  /** The podcaster's own "Make clips": queue one of their finished recordings that hasn't been clipped (or failed). */
  registerCreatomate(app, requireAdmin, requireAgent);
  registerGlimpse(app, requireAdmin, requireAgent);
  registerRadioVoice(app, requireAdmin, requireAgent);
  registerRadioSetup(app, requireAdmin);

  app.post("/api/host/recordings/:id/clip", requireHostSession, async (req, res) => {
    const email = (getSessionEmail(req) ?? "").trim().toLowerCase();
    if (!(await canPost(email))) return res.status(403).json({ message: "This isn't switched on for your account yet." });
    const rec = await storage.getRecording(Number(req.params.id));
    if (!rec || rec.email.trim().toLowerCase() !== email) return res.status(404).json({ message: "No such recording." });
    if (rec.status !== "Ready") return res.status(409).json({ message: "That recording is still being saved." });
    if (rec.clipStatus === "queued" || rec.clipStatus === "running") return res.json({ ok: true, already: true });
    if (rec.clipStatus === "done") return res.status(409).json({ message: "Clips are already made for this one." });
    const options = allShapes(parseClipOptions(req.body?.options ?? rec.clipOptions));
    // A MilitaryVoices Radio show keeps its over/under stack: the screen starts from what this browser last used, not from the show, so "automatic" must not undo it. Following the speaker or side by side are real choices and are kept.
    if (parseClipOptions(rec.clipOptions).layout === "radio" && (options.layout === undefined || options.layout === "auto" || options.layout === "stacked")) options.layout = "radio";
    if (!rec.postifyBeta) {
      const allowance = await postifyAllowance(email);
      if (!allowance.unlimited && rec.durationSec > BETA_MAX_SEC()) return res.status(400).json({ message: `The beta takes episodes up to ${allowance.maxMinutes} minutes.` });
      let paid;
      try {
        paid = await payForEpisode(email, rec, allowance, episodeCredits(options, rec.durationSec > 0 && rec.durationSec <= SHORT_VIDEO_SEC ? 1 : await clipsFor(email)));
      } catch (err: any) {
        console.error("Charging an episode failed:", err?.message);
        return res.status(502).json({ message: "We couldn't record the extra credits with Stripe just now. Try again in a moment." });
      }
      if (paid === "no") return res.status(402).json({ message: needCredits(allowance) });
      if (paid === "limit") return res.status(402).json({ message: OVER_LIMIT });
      if (paid === "free") await storage.markPostifyBeta(rec.id);
    }
    await storage.setClipOptions(rec.id, JSON.stringify(options));
    await storage.setClipStatus(rec.id, "queued", "");
    res.json({ ok: true });
  });

  // "Generate more": another set of clips from an episode that's done, none
  // overlapping the ones it has. Charged like the clips of an episode (2 a
  // clip animated, 1 Classic), never the clean episode again.
  app.post("/api/host/recordings/:id/more-clips", requireHostSession, async (req, res) => {
    const email = (getSessionEmail(req) ?? "").trim().toLowerCase();
    if (!(await canPost(email))) return res.status(403).json({ message: "This isn't switched on for your account yet." });
    const rec = await storage.getRecording(Number(req.params.id));
    if (!rec || rec.email.trim().toLowerCase() !== email) return res.status(404).json({ message: "No such recording." });
    if (rec.clipStatus === "queued" || rec.clipStatus === "running") return res.json({ ok: true, already: true });
    if (rec.clipStatus !== "done") return res.status(409).json({ message: "Make this episode's clips first." });
    const opts = parseClipOptions(rec.clipOptions);
    const count = await clipsFor(email);
    const credits = opts.captions === "classic" ? count : count * 2;
    const allowance = await postifyAllowance(email);
    // One charge per run: the ref is the clips it has now, so a double click is the same run, never two.
    const have = await storage.listClips(rec.id);
    let paid;
    try {
      paid = await chargeCredits(email, allowance, credits, `more:${rec.id}:${have.length}:${have.reduce((m, c) => Math.max(m, c.id), 0)}`, `Pōstify: ${count} more clips from ${rec.title || "an episode"}`);
    } catch (err: any) {
      console.error("Charging more clips failed:", err?.message);
      return res.status(502).json({ message: "We couldn't record the extra credits with Stripe just now. Try again in a moment." });
    }
    if (paid === "no") return res.status(402).json({ message: "Not enough credits for more clips. Pick a plan or buy credits." });
    if (paid === "limit") return res.status(402).json({ message: OVER_LIMIT });
    const avoid = have.map((c) => [c.startSec, c.endSec] as [number, number]);
    await storage.setClipOptions(rec.id, JSON.stringify({ ...opts, more: { count, avoid } }));
    await storage.setClipStatus(rec.id, "queued", "");
    res.json({ ok: true, count, credits });
  });

  /**
   * The podcaster's "Clean it again": the ums, false starts and long pauses
   * taken out once more (after an edit, or just to have it), clips untouched.
   * One credit, like the clean episode in a first run.
   */
  app.post("/api/host/recordings/:id/reclean", requireHostSession, async (req, res) => {
    const email = (getSessionEmail(req) ?? "").trim().toLowerCase();
    if (!(await canPost(email))) return res.status(403).json({ message: "This isn't switched on for your account yet." });
    const rec = await storage.getRecording(Number(req.params.id));
    if (!rec || rec.email.trim().toLowerCase() !== email) return res.status(404).json({ message: "No such recording." });
    if (rec.status !== "Ready" || rec.clipStatus !== "done") return res.status(409).json({ message: "Pōstify this one first." });
    let prev: Record<string, unknown> = {};
    try { prev = rec.clean ? JSON.parse(rec.clean) : {}; } catch { prev = {}; }
    if (prev.status === "queued" || prev.status === "running") return res.json({ ok: true, already: true });
    const allowance = await postifyAllowance(email);
    let paid;
    try {
      paid = await chargeCredits(email, allowance, 1, `reclean:${rec.id}:${String(prev.at ?? "first")}`, `Pōstify: clean ${rec.title || "an episode"} again`);
    } catch (err: any) {
      console.error("Charging a re-clean failed:", err?.message);
      return res.status(502).json({ message: "We couldn't record the credit with Stripe just now. Try again in a moment." });
    }
    if (paid === "no") return res.status(402).json({ message: needCredits(allowance) });
    if (paid === "limit") return res.status(402).json({ message: OVER_LIMIT });
    await allowClean(rec.id);
    await storage.setClean(rec.id, JSON.stringify({ ...prev, status: "queued", at: new Date().toISOString() }));
    res.json({ ok: true });
  });

  /** Make the clean episode again, without touching the clips. */
  app.post("/api/admin/recordings/:id/reclean", requireAdmin, async (req, res) => {
    const rec = await storage.getRecording(Number(req.params.id));
    if (!rec || rec.status !== "Ready" || rec.clipStatus !== "done") return res.status(409).json({ message: "Clip it first." });
    let prev: Record<string, unknown> = {};
    try { prev = rec.clean ? JSON.parse(rec.clean) : {}; } catch { prev = {}; }
    await allowClean(rec.id);
    await storage.setClean(rec.id, JSON.stringify({ ...prev, status: "queued", at: new Date().toISOString() }));
    res.json({ ok: true });
  });
  registerCleanStop(app, requireAdmin);

  /** Point the Library's clean copy at the current clean file (after a re-clean made before the copy followed it). */
  app.post("/api/admin/recordings/:id/clean/copy", requireAdmin, async (req, res) => {
    const rec = await storage.getRecording(Number(req.params.id));
    let c: CleanResult | null = null;
    try { c = rec?.clean ? JSON.parse(rec.clean) : null; } catch { c = null; }
    if (!rec || c?.status !== "done" || !c.videoKey) return res.status(409).json({ message: "The clean episode isn't ready yet." });
    const copy = await storage.saveCleanCopy(rec, c.videoKey, Math.max(0, (c.durationSec ?? rec.durationSec) - (c.removedSec ?? 0)));
    res.json({ id: copy.id, url: copy.url, durationSec: copy.durationSec, follows: copy.url === c.videoKey });
  });

  /** Take a job out of the queue (one that keeps freezing and holds up the rest); "Clip again" puts it back. */
  app.post("/api/admin/recordings/:id/hold", requireAdmin, async (req, res) => {
    const rec = await storage.getRecording(Number(req.params.id));
    if (!rec) return res.status(404).json({ message: "No such recording." });
    await storage.setClipStatus(rec.id, "failed", "Held by the producer so the queue could move. Press Clip again to run it.");
    res.json({ ok: true });
  });

  app.post("/api/admin/recordings/:id/reclip", requireAdmin, async (req, res) => {
    const rec = await storage.getRecording(Number(req.params.id));
    if (!rec || rec.status !== "Ready") {
      res.status(404).json({ message: "That recording isn't finished." });
      return;
    }
    await storage.setClipStatus(rec.id, "queued", "");
    res.json({ ok: true });
  });

  /** Forwarded mail is somebody else's text going into an HTML email of ours. */
  const esc = (v: string) =>
    v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

  // ---- Resend inbound ------------------------------------------------------------
  //      Mail to hello@ is received by Resend, which POSTs a metadata-only
  //      event and keeps the body behind an API call. Nothing read those, so
  //      every reply a podcaster sent went into Resend and stopped there —
  //      including the ones our own emails asked for ("reply with the episode
  //      name", "reply with your handles").
  //
  //      This forwards them to a person. Reply-to is set to whoever wrote in,
  //      so hitting reply in the forwarded copy goes back to them and not to
  //      ourselves, which is the whole point of a forward.
  /**
   * Which domains this app is allowed to forward mail for.
   *
   * A list rather than a single name because the event carries whatever the
   * sender typed — several recipients, display names, capitals — and because
   * one Resend account serves more than one of these projects.
   */
  const OUR_DOMAINS = (process.env.INBOUND_DOMAINS || "militaryvoices.ai,militaryvoice.ai,militaryvoice.io")
    .split(",")
    .map((d) => d.trim().toLowerCase())
    .filter(Boolean);

  function addressedToUs(to: string): boolean {
    const addresses = String(to ?? "")
      .split(/[,;]/)
      .map((part) => {
        // "Name <a@b.com>" and a bare "a@b.com" both have to work.
        const m = part.match(/<([^>]+)>/);
        return (m ? m[1] : part).trim().toLowerCase();
      })
      .filter((a) => a.includes("@"));
    // A subdomain counts: mail to anything.militaryvoice.ai is still ours.
    // So does the account's own Resend receiving address (<id>.resend.app):
    // once the domain's mail moved to Google, hello@ reaches us by being
    // forwarded there, and a forward can carry that address as the To.
    return addresses.some((a) => {
      const domain = a.slice(a.lastIndexOf("@") + 1);
      return domain.endsWith(".resend.app") || OUR_DOMAINS.some((d) => domain === d || domain.endsWith(`.${d}`));
    });
  }

  app.post("/api/webhooks/resend-inbound", async (req, res) => {
    // Its own secret. Svix issues one per endpoint, so the variable the
    // tracking webhook uses will not verify this one.
    const secret = process.env.RESEND_INBOUND_SECRET ?? "";
    const id = req.get("svix-id") ?? "";
    const ts = req.get("svix-timestamp") ?? "";
    const sigHeader = req.get("svix-signature") ?? "";
    const raw = (req as any).rawBody as Buffer | undefined;

    if (!secret || !id || !ts || !sigHeader || !raw) {
      res.status(401).json({ message: "Unsigned." });
      return;
    }
    // Five minutes, so a captured POST cannot be replayed at us tomorrow.
    if (Math.abs(Date.now() / 1000 - Number(ts)) > 300) {
      res.status(401).json({ message: "Stale." });
      return;
    }
    const key = Buffer.from(secret.replace(/^whsec_/, ""), "base64");
    const expected = crypto.createHmac("sha256", key).update(`${id}.${ts}.${raw.toString("utf8")}`).digest("base64");
    // Header is a space-separated list of "v1,<sig>" — more than one while a
    // secret is being rotated.
    const offered = sigHeader.split(" ").map((p) => p.split(",")[1]).filter(Boolean);
    const ok = offered.some((sig) => {
      const a = Buffer.from(sig);
      const b = Buffer.from(expected);
      return a.length === b.length && crypto.timingSafeEqual(a, b);
    });
    if (!ok) {
      res.status(401).json({ message: "Bad signature." });
      return;
    }

    // Acknowledge before doing any work: Resend retries, and a retry storm on
    // a bug of ours is worse than one missed forward. The work is handed to
    // waitUntil so Vercel does not freeze the function the moment it answers.
    res.json({ ok: true });

    const work = (async () => {
    try {
      const evt = JSON.parse(raw.toString("utf8")) as any;
      if (evt?.type !== "email.received") return;
      const d = evt.data ?? {};
      const emailId = d.email_id ?? d.id ?? "";
      const from = Array.isArray(d.from) ? d.from.join(", ") : String(d.from ?? "unknown");
      const to = Array.isArray(d.to) ? d.to.join(", ") : String(d.to ?? "");
      const subject = String(d.subject ?? "(no subject)");

      // The body lives behind a second call. If that shape ever changes we
      // still forward what the event carried, because a forward with only a
      // subject line beats silence.
      let body = "";
      // The sender's own HTML, when that is all they sent. Wrapping it in
      // <pre> and escaping it — what happened before — forwarded a wall of
      // markup; a reply from a podcaster's mail client usually has no text
      // part at all.
      let bodyHtml = "";
      let messageId = "";
      let mailHeaders: unknown = null;
      if (emailId && process.env.RESEND_API_KEY) {
        try {
          const r = await fetch(`https://api.resend.com/emails/receiving/${emailId}`, {
            headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}` },
          });
          if (r.ok) {
            const full = (await r.json()) as any;
            messageId = String(full.message_id ?? full.headers?.["message-id"] ?? full.headers?.["Message-ID"] ?? "");
            mailHeaders = full.headers ?? null;
            bodyHtml = String(full.html ?? "");
            body = String(full.text ?? "") || bodyHtml
              .replace(/<style[\s\S]*?<\/style>/gi, "")
              .replace(/<br\s*\/?>/gi, "\n")
              .replace(/<\/(p|div|tr|li|h[1-6])>/gi, "\n")
              .replace(/<[^>]+>/g, "")
              .replace(/&nbsp;/g, " ")
              .replace(/\n{3,}/g, "\n\n")
              .trim();
          } else {
            body = `(Couldn't fetch the body: HTTP ${r.status}. Open it in Resend — id ${emailId}.)`;
          }
        } catch (err) {
          body = `(Couldn't fetch the body. Open it in Resend — id ${emailId}.)`;
        }
      }

      // Only mail that was actually addressed to us.
      //
      // Resend raises email.received for the whole account, not per domain, so
      // this endpoint was handed every inbound message the account took —
      // including another project's load board at loads@inbound.smartloads.io
      // — and forwarded all of it. The webhook is not wrong to receive them;
      // it was wrong to assume anything that arrived was ours.
      if (!addressedToUs(to)) {
        console.log(`Inbound mail for ${to} is not ours — not forwarding.`);
        return;
      }

      const header = `From: ${from}\nTo: ${to}\nSubject: ${subject}\n\n`;
      await sendOneOffEmail({ kind: "inbound-forward",
        to: process.env.FORWARD_INBOX || "andrew@podlogix.co",
        subject: `Fwd: ${subject}`,
        text: header + body,
        html:
          `<p style="color:#555;font-size:13px">From: ${esc(from)}<br>To: ${esc(to)}<br>Subject: ${esc(subject)}</p><hr>` +
          // Scripts stripped; everything else is theirs to render as sent.
          (bodyHtml
            ? bodyHtml.replace(/<script[\s\S]*?<\/script>/gi, "")
            : `<pre style="white-space:pre-wrap;font-family:inherit">${esc(body)}</pre>`),
        replyTo: Array.isArray(d.from) ? d.from[0] : String(d.from ?? ""),
      });
      console.log(`Forwarded inbound mail from ${from}: ${subject}`);

      // Filed, then drafted. The forward above is the safety net; this is
      // what puts the reply in the activity log with an answer ready.
      try {
        if (await storage.findInboundByResendId(String(emailId))) return;
        const fromRaw = Array.isArray(d.from) ? String(d.from[0] ?? "") : String(d.from ?? "");
        const fm = fromRaw.match(/^\s*"?([^"<]*?)"?\s*<([^>]+)>\s*$/);
        const fromEmail = (fm ? fm[2] : fromRaw).trim().toLowerCase();
        const fromName = (fm ? fm[1] : "").trim();
        const automatic = isAutomaticMail({ subject, fromEmail, bodyText: body }, mailHeaders);
        const row = await storage.createInbound({
          resendId: String(emailId),
          messageId,
          fromEmail,
          fromName,
          toAddr: to,
          subject,
          bodyText: body,
          receivedAt: String(d.created_at ?? new Date().toISOString()),
          broadcastId: await matchBroadcast(subject),
          category: "",
          summary: "",
          draftFrom: "team",
          draftSubject: "",
          draftText: "",
          // Automatic mail (no-reply, codes, notices, newsletters) arrives as "No reply needed" (Andrew, 24 Nov).
          status: automatic ? "ignored" : "new",
          ...(automatic ? { readAt: new Date().toISOString() } : {}),
          repliedAt: null,
          replyResendId: "",
          replyFrom: "",
          replyText: "",
          ackAt: null,
          ackResendId: "",
          ackText: "",
        });
        if (automatic) { console.log(`Inbound from ${fromEmail} is automatic: filed as No reply needed.`); return; }
        await draftLater(row.id, { ack: true });
      } catch (err) {
        console.error("Inbound filing failed:", err);
      }
    } catch (err) {
      console.error("Inbound forward failed:", err);
    }
    })();
    try { waitUntil(work); } catch { /* not on Vercel */ }
  });

  /**
   * Draft after the response has gone. On Vercel a function is frozen once it
   * answers, so anything left running is lost — the first filed reply sat at
   * "new" with no draft for that reason. waitUntil keeps the function alive
   * for the promise; off Vercel it just runs.
   */
  function draftLater(rowId: number, opts: { ack?: boolean } = {}) {
    const job = (async () => {
      const row = await storage.getInbound(rowId);
      if (!row) return;
      // Anyone on the watch list (setting mail:watch, comma separated) gets Andrew an email the moment they write in.
      try {
        const watch = ((await storage.getSetting("mail:watch")) ?? "").split(/[,\s]+/).map((e) => e.trim().toLowerCase()).filter(Boolean);
        if (watch.includes(row.fromEmail.trim().toLowerCase())) {
          const who = row.fromName && row.fromName !== row.fromEmail ? row.fromName : row.fromEmail;
          const body = String(row.bodyText ?? "").split(/\n>|\nOn .* wrote:/)[0].trim().slice(0, 1200);
          const link = `${SITE_ORIGIN}/admin/crm?with=${encodeURIComponent(row.fromEmail)}&focus=in-${row.id}`;
          await sendOneOffEmail({ kind: "watch-alert", to: "andrew@podlogix.co", subject: `${who} replied: ${row.subject}`.slice(0, 200), text: `${who} <${row.fromEmail}> wrote:\n\n${body}\n\nOpen it in Mail: ${link}`, html: `<div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;padding:24px;color:#1a1a1a;font-size:16px;line-height:1.5"><p><b>${who.replace(/</g, "&lt;")}</b> wrote:</p><blockquote style="margin:0;padding:0 0 0 14px;border-left:3px solid #ccd">${body.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/\n/g, "<br>")}</blockquote><p><a href="${link}">Open it in Mail</a></p></div>` });
        }
      } catch (err) {
        console.warn("Watch alert failed:", (err as Error).message);
      }
      // Riccoh sees what the people on his copy list write to us (Andrew, 23 Nov: "ones to/from Frank for sure"); replies go to hello@.
      try {
        if (row.toAddr !== "Help chat" && (await copiesRiccoh(row.fromEmail))) {
          const who = row.fromName && row.fromName !== row.fromEmail ? row.fromName : row.fromEmail;
          const body = String(row.bodyText ?? "").split(/\n>|\nOn .* wrote:/)[0].trim().slice(0, 8000);
          const esc = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;");
          await sendOneOffEmail({ kind: "riccoh-copy", to: RICCOH_EMAIL, replyTo: "hello@militaryvoices.ai", subject: `${who} wrote to us: ${row.subject}`.slice(0, 200), text: `${who} <${row.fromEmail}> wrote to hello@militaryvoices.ai:\n\n${body}\n\nYour copy. The team answers from hello@.`, html: `<div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;padding:24px;color:#1a1a1a;font-size:16px;line-height:1.5"><p><b>${esc(who)}</b> wrote to hello@militaryvoices.ai:</p><blockquote style="margin:0;padding:0 0 0 14px;border-left:3px solid #ccd">${esc(body).replace(/\n/g, "<br>")}</blockquote><p style="color:#667085;font-size:14px">Your copy. The team answers from hello@.</p></div>` });
        }
      } catch (err) {
        console.warn("Riccoh copy failed:", (err as Error).message);
      }
      let draft: Awaited<ReturnType<typeof draftReply>> | undefined;
      try {
        draft = await draftReply(row);
        await storage.updateInbound(row.id, { category: draft.category, summary: draft.summary, draftFrom: draft.from, draftSubject: draft.subject, draftText: draft.reply, status: "drafted" });
      } catch (err) {
        console.error("Inbound draft failed:", err);
      }
      // The team's Slack channel hears about it once Alex has done his part (or not).
      let alex: "answered" | "person" | "followup" | "none" | "skip" = "none";
      const tellSlack = () => alex === "skip" ? Promise.resolve() : slackInbound({
        inboundId: row.id, fromName: row.fromName, fromEmail: row.fromEmail, subject: row.subject,
        summary: draft?.summary ?? "", source: row.toAddr === "Help chat" ? "help" : "email", alex,
      });
      if (!opts.ack) { await tellSlack(); return; }
      // Alex's first reply: everyone who writes in hears back at once — thanks,
      // the answer when the help desk knows it, and a person if that did not
      // cover it — then follow-ups while he has the answers. Never to a
      // machine, a newsletter or a pitch (the drafter says which), and never
      // to a mail filed by hand. If the drafter failed, only people we know.
      try {
        if (looksAutomatic(row)) { alex = "skip"; return; }
        const known = await isKnownSender(row.fromEmail, row.subject);
        if (draft ? !draft.respond : !known) { alex = "skip"; return; }
        // A nudge waiting for this person (Frank's "meet Lori", 21 Nov) goes out instead of the acknowledgement,
        // so they get one email, not two. Their email still needs a person's reply, so it stays on Needs a reply.
        if (await fireNudgeFor(row.fromEmail, "email").catch(() => false)) {
          await storage.updateInbound(row.id, { ackAt: new Date().toISOString(), ackText: "(A one-time note went out instead of the acknowledgement.)" });
          alex = "person";
          return;
        }
        // The first mail in a conversation always hears back. After that Alex
        // follows up only when he has the answer, only until a person on the
        // team has replied in the thread, and at most four times a day (so two
        // machines can never talk to each other all night).
        const thread = (await storage.listInboundByEmail(row.fromEmail)).filter((r) => r.id !== row.id && threadKey(r.subject) === threadKey(row.subject));
        const alexToday = thread.filter((r) => r.ackAt && Date.now() - Date.parse(r.ackAt) < 24 * 3600_000).length;
        const followUp = alexToday > 0;
        if (followUp) {
          const personReplied = thread.some((r) => r.repliedAt && r.replyFrom && r.replyFrom !== "alex");
          if (!draft?.ack || personReplied || alexToday >= 4) return;
        }
        const first = await firstNameFor(row);
        let { subject, text, html: body } = composeAck(row, draft?.ack ?? "", first, followUp);
        // Andrew's rule (22 Nov): Alex never names him to a customer. If the drafted answer does, send the plain
        // acknowledgement instead and leave the answer to a person; if even that would, send nothing.
        let heldAnswer = false;
        if (mailGuard({ to: row.fromEmail, subject, text, html: body, recipientName: row.fromName })) {
          if (followUp || !draft?.ack) { console.warn(`Alex's reply to ${row.fromEmail} named Andrew: not sent.`); alex = "person"; return; }
          ({ subject, text, html: body } = composeAck(row, "", first, false));
          heldAnswer = true;
          if (mailGuard({ to: row.fromEmail, subject, text, html: body, recipientName: row.fromName })) { alex = "person"; return; }
          void slackNote(`:no_entry: Alex's drafted answer to ${row.fromEmail} named Andrew, so only the plain acknowledgement went. A person needs to answer: "${row.subject.slice(0, 120)}"`).catch(() => {});
        }
        // The Marathon's frame for the yearly event; the platform's for everything else.
        const marathon = draft ? draft.topic === "marathon" : known;
        const html = emailShell({
          banner: marathon ? EMAIL_BANNERS.podcasters : EMAIL_BANNERS.studio,
          eyebrow: marathon ? "The Podcast Marathon · 5 October" : "MilitaryVoices.io",
          heading: followUp ? subject.replace(/^(re:\s*)+/i, "") : draft?.ack && !heldAnswer ? "Here's your answer" : "We got your email",
          body,
        });
        const headers: Record<string, string> = {};
        if (row.messageId) { headers["In-Reply-To"] = row.messageId; headers["References"] = row.messageId; }
        const id = await sendOneOffEmail({ kind: "ack", to: row.fromEmail, subject, html, text, headers, recipientName: row.fromName });
        if (!id) return;
        const now = new Date().toISOString();
        // Alex replied: read and replied, off Needs a reply, shown as "Alex replied" (Andrew, 20 Nov). When he
        // said a person will follow up, Slack still hears it (tellSlack below).
        const settled = draft && draft.ack && !draft.needsPerson && !heldAnswer;
        alex = followUp ? "followup" : settled ? "answered" : "person";
        // Answered: archived (Andrew, 24 Nov). When he told them a person will follow up, it stays in the Inbox for that person.
        await storage.updateInbound(row.id, { ackAt: now, ackResendId: id, ackText: text, status: "sent", archived: alex !== "person", readAt: now, repliedAt: now, replyResendId: id, replyFrom: "alex", replyText: text });
        const featured = await storage.getFeaturedEvent();
        await storage.recordOneOffSend({ eventId: featured?.id ?? null, subject, bodyText: text, sender: "team", banner: "podcasters", email: row.fromEmail, resendId: id });
        console.log(`Auto-acknowledged ${row.fromEmail}: ${subject}`);
      } catch (err) {
        console.error("Inbound ack failed:", err);
      } finally {
        await tellSlack();
      }
    })();
    try { waitUntil(job); } catch { /* not on Vercel */ }
    return job;
  }

  /** Who on the lineup has connected what — for the overview tiles. */
  app.get("/api/admin/connections", requireAdmin, async (req, res) => {
    noStore(res);
    const featured = await storage.getFeaturedEvent();
    const eventId = Number(req.query.eventId) || featured.id;
    const ev = (await storage.getEventById(eventId)) ?? featured;
    const dayLength = Math.floor((ev.durationHours * 60) / ev.slotMinutes);
    const lineup = new Set(
      (await storage.listSignups(eventId)).filter((x) => x.status !== "cancelled" && x.slotIndex < dayLength).map((x) => x.email.trim().toLowerCase()),
    );
    const youtube = new Set((await storage.listYoutubeAccounts()).map((a) => a.email.trim().toLowerCase()));
    for (const e of Array.from(lineup)) if (await getYoutubeKey(e).catch(() => "")) youtube.add(e);
    const social = new Set(
      (await storage.listAllProfiles())
        .filter((p) => p.socialAccounts && p.socialAccounts.trim() !== "" && p.socialAccounts.trim() !== "[]")
        .map((p) => p.email.trim().toLowerCase()),
    );
    res.json({
      lineup: lineup.size,
      youtube: Array.from(lineup).filter((e) => youtube.has(e)).length,
      social: Array.from(lineup).filter((e) => social.has(e)).length,
    });
  });

  // ---- Inbox: replies that came in, with a draft answer each ----------------
  app.get("/api/admin/inbound", requireAdmin, async (_req, res) => {
    noStore(res);
    res.json((await storage.listInbound()).map((r) => ({ ...r, saidText: stripQuoted(r.bodyText) })));
  });

  /** File a reply by hand — one that arrived before the inbox existed. */
  app.post("/api/admin/inbound", requireAdmin, async (req, res) => {
    const fromEmail = String(req.body?.fromEmail ?? "").trim().toLowerCase();
    const subject = String(req.body?.subject ?? "").trim();
    const bodyText = String(req.body?.bodyText ?? "").trim();
    if (!fromEmail.includes("@") || !bodyText) return res.status(400).json({ message: "Need a sender and the text." });
    const row = await storage.createInbound({
      resendId: "", messageId: "", fromEmail, fromName: String(req.body?.fromName ?? "").trim(), toAddr: "hello@militaryvoices.ai",
      subject, bodyText, receivedAt: String(req.body?.receivedAt ?? new Date().toISOString()), broadcastId: await matchBroadcast(subject),
      category: "", summary: "", draftFrom: "team", draftSubject: "", draftText: "", status: "new", repliedAt: null, replyResendId: "", replyFrom: "", replyText: "",
      ackAt: null, ackResendId: "", ackText: "",
    });
    res.json(row);
    draftLater(row.id);
  });

  app.post("/api/admin/inbound/:id/redraft", requireAdmin, async (req, res) => {
    const row = await storage.getInbound(Number(req.params.id));
    if (!row) return res.status(404).json({ message: "No such reply." });
    try {
      const draft = await draftReply(row);
      await storage.updateInbound(row.id, { category: draft.category, summary: draft.summary, draftFrom: draft.from, draftSubject: draft.subject, draftText: draft.reply, status: row.status === "new" ? "drafted" : row.status });
      res.json(await storage.getInbound(row.id));
    } catch (err) {
      res.status(502).json({ message: (err as Error).message });
    }
  });

  app.post("/api/admin/inbound/:id/ignore", requireAdmin, async (req, res) => {
    const row = await storage.getInbound(Number(req.params.id));
    if (!row) return res.status(404).json({ message: "No such reply." });
    await storage.updateInbound(row.id, { status: row.status === "ignored" ? "drafted" : "ignored" });
    res.json(await storage.getInbound(row.id));
  });

  /**
   * Send the answer. From Riccoh or from the team, as the person chose;
   * threaded under their message; filed as a one-off send so it shows in the
   * activity log and in the contact's history like everything else we send.
   */
  /**
   * What came attached to an inbound email: listed from the mail service
   * (Resend keeps the files), each with a short-lived download link. Our
   * forward to the inbox carries only the words, so this is where the files are.
   */
  async function inboundAttachments(resendId: string): Promise<{ id: string; filename: string; contentType: string; size: number; url: string }[]> {
    if (!resendId || resendId.startsWith("help-q:") || !process.env.RESEND_API_KEY) return [];
    const r = await fetch(`https://api.resend.com/emails/receiving/${encodeURIComponent(resendId)}/attachments`, { headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}` }, signal: AbortSignal.timeout(15_000) });
    if (!r.ok) return [];
    const j = (await r.json().catch(() => ({}))) as { data?: any[] };
    return (j.data ?? []).map((a) => ({ id: String(a.id ?? ""), filename: String(a.filename ?? "attachment"), contentType: String(a.content_type ?? ""), size: Number(a.size) || 0, url: String(a.download_url ?? "") })).filter((a) => a.id && a.url);
  }
  app.get("/api/admin/inbound/:id/attachments", requireAdmin, async (req, res) => {
    noStore(res);
    const row = await storage.getInbound(Number(req.params.id));
    if (!row) return res.status(404).json({ message: "No such email." });
    res.json(await inboundAttachments(row.resendId));
  });
  /** A photo someone emailed in: made their headshot, as the headshot page does (web copy and print copy). */
  /** An inbound email's attachment, through us: the mail service's own link refuses a browser on our site. */
  app.get("/api/admin/inbound/:id/attachments/:aid/file", requireAdmin, async (req, res) => {
    const row = await storage.getInbound(Number(req.params.id));
    if (!row) return res.status(404).json({ message: "No such email." });
    const a = (await inboundAttachments(row.resendId)).find((x) => x.id === req.params.aid);
    if (!a) return res.status(404).json({ message: "No such file." });
    const file = await fetch(a.url, { signal: AbortSignal.timeout(60_000) }).catch(() => null);
    if (!file?.ok) return res.status(502).json({ message: "The mail service didn't hand it over." });
    res.setHeader("Content-Type", a.contentType || "application/octet-stream");
    res.setHeader("Cache-Control", "no-store");
    res.send(Buffer.from(await file.arrayBuffer()));
  });

  app.post("/api/admin/inbound/:id/attachments/:aid/headshot", requireAdmin, async (req, res) => {
    const row = await storage.getInbound(Number(req.params.id));
    if (!row) return res.status(404).json({ message: "No such email." });
    const a = (await inboundAttachments(row.resendId)).find((x) => x.id === req.params.aid);
    if (!a || !/^image\//.test(a.contentType)) return res.status(400).json({ message: "That isn't a picture." });
    try {
      const file = await fetch(a.url, { signal: AbortSignal.timeout(60_000) });
      if (!file.ok) throw new Error(`download ${file.status}`);
      const saved = await enhanceAndSavePhoto(Buffer.from(await file.arrayBuffer()));
      const email = row.fromEmail.trim().toLowerCase();
      const updated = await storage.upsertProfile(email, { photoUrl: saved.url, ...(saved.originalUrl ? { photoOriginalUrl: saved.originalUrl } : {}) } as never);
      await storage.syncSignupsFromProfile(email, updated);
      res.json({ ok: true, photoUrl: saved.url, print: !!saved.originalUrl });
    } catch (err) {
      console.error("Headshot from email failed:", err);
      res.status(502).json({ message: "Couldn't use that picture. Download it and upload it on their profile instead." });
    }
  });

  app.post("/api/admin/inbound/:id/reply", requireAdmin, async (req, res) => {
    const row = await storage.getInbound(Number(req.params.id));
    if (!row) return res.status(404).json({ message: "No such reply." });
    const text = String(req.body?.text ?? "").trim();
    // A session with the send key: always the team from hello@, never Riccoh.
    const viaKey = (req as any).viaSendKey === true;
    const from = !viaKey && req.body?.from === "riccoh" ? "riccoh" : "team";
    const approval = String(req.body?.approval ?? "").trim().slice(0, 500);
    const dayKey = `send-key:day:${new Date().toISOString().slice(0, 10)}`;
    // The VPS Inbox desk's routine replies (Andrew's standing 7 Oct rule): no quoted go, but the server's own checks,
    // the desk:routine switch (off / dry / on) and a cap of 15 a day (server/inboxDesk.ts).
    const routine = viaKey && req.body?.mode === "routine";
    const category = String(req.body?.category ?? "").trim().toLowerCase();
    let routineMode: DeskMode | null = null;
    if (routine) {
      if (!text) return res.status(400).json({ message: "Nothing to send." });
      const gate = await routineGate(row, text, category);
      if (gate.refuse) return res.status(403).json({ message: gate.refuse, hold: true });
      routineMode = gate.mode;
      if (gate.dry) {
        const drySubject = String(req.body?.subject ?? row.draftSubject ?? "").trim() || (row.subject.startsWith("Re:") ? row.subject : `Re: ${row.subject}`);
        const refusedDry = mailGuard({ to: row.fromEmail, subject: drySubject, text, html: "", bcc: [], kind: "reply", recipientName: row.fromName });
        if (refusedDry) return res.status(403).json({ message: refusedDry, hold: true });
        await noteRoutine(row, drySubject, text, category, "dry");
        return res.json({ dry: true, wouldSend: true });
      }
    } else if (viaKey) {
      if (approval.length < 2) return res.status(400).json({ message: "Quote Andrew's go on this exact text in approval." });
      // Alex's auto-acknowledgement marks most messages replied, and a follow-up Andrew approved is fine (Frank's "email
      // you right away"), so the only block is the same words to the same message twice: a retry, not a new reply.
      const last = await storage.getSetting(`send-key:last:${row.id}`).catch(() => null);
      if (last && last === crypto.createHash("sha256").update(text).digest("hex")) return res.status(409).json({ message: "That exact reply has already gone to them." });
      if ((Number(await storage.getSetting(dayKey).catch(() => "0")) || 0) >= 20) return res.status(429).json({ message: "20 sends today with the key: that's the limit. Use the admin screen." });
    }
    const subject = String(req.body?.subject ?? row.draftSubject ?? "").trim() || (row.subject.startsWith("Re:") ? row.subject : `Re: ${row.subject}`);
    if (!text) return res.status(400).json({ message: "Nothing to send." });
    // Web addresses in the reply become links (a full stop or bracket after one stays outside it).
    const linkify = (h: string) => h.replace(/https?:\/\/[^\s<]+/g, (u) => {
      const m = u.match(/^(.*?)([.,;:!?)\]]*)$/)!;
      return `<a href="${m[1]}" style="color:#053877;font-weight:600;">${m[1]}</a>${m[2]}`;
    });
    const paragraphs = text.split(/\n{2,}/).map((p) => `<p>${linkify(esc(p)).replace(/\n/g, "<br>")}</p>`).join("\n");
    const html = emailShell({ banner: EMAIL_BANNERS.podcasters, eyebrow: "MilitaryVoices.io", heading: subject.replace(/^re:\s*/i, ""), body: paragraphs });
    const headers: Record<string, string> = {};
    if (row.messageId) { headers["In-Reply-To"] = row.messageId; headers["References"] = row.messageId; }
    // Andrew's rule (22 Nov): a plain no, before anything is sent, when it names him, comes from him or copies him.
    const bcc = bccFor(from, row.fromEmail);
    const refused = mailGuard({ to: row.fromEmail, subject, text, html, bcc, kind: "reply", recipientName: row.fromName });
    if (refused) return res.status(400).json({ message: refused });
    const id = await sendOneOffEmail({ kind: "reply", to: row.fromEmail, subject, html, text, headers, bcc, recipientName: row.fromName });
    if (!id) return res.status(502).json({ message: "The mail provider didn't accept it." });
    const now = new Date().toISOString();
    await storage.updateInbound(row.id, { status: "sent", archived: true, repliedAt: now, replyResendId: id, replyFrom: from, replyText: text });
    // An Ask Alex question: the same answer in their chat too, which pops open with it (Andrew, 21 Dec 2026).
    await keepChatReply(row, text).catch((err) => console.error("Reply sent but not put in their chat:", err));
    // And it closes the loop: the help desk question is answered, and the reply goes into the KB for a general version.
    await kbFromReply(row, text, from).catch((err) => console.error("Reply sent but not put in the KB:", err));
    try {
      const featured = await storage.getFeaturedEvent();
      await storage.recordOneOffSend({ eventId: featured?.id ?? null, subject, bodyText: text, sender: from === "riccoh" ? "member:1" : "team", banner: "podcasters", email: row.fromEmail, resendId: id });
    } catch (err) {
      console.error("Reply sent but not logged:", err);
    }
    if (routine && routineMode) {
      await noteRoutine(row, subject, text, category, routineMode);
    } else if (viaKey) {
      await storage.setSetting(dayKey, String((Number(await storage.getSetting(dayKey).catch(() => "0")) || 0) + 1)).catch(() => {});
      await storage.setSetting(`send-key:last:${row.id}`, crypto.createHash("sha256").update(text).digest("hex")).catch(() => {});
      const first = text.replace(/\s+/g, " ").slice(0, 280);
      void slackNote(`:outbox_tray: A Claude session sent a reply with the send key, from hello@ to ${row.fromEmail}: "${subject}"\n> ${first}${text.length > 280 ? "…" : ""}\nAndrew's go: "${approval}"`).catch(() => {});
    }
    res.json(await storage.getInbound(row.id));
  });

  // ---- LiveKit webhook ----------------------------------------------------------
  //      LiveKit signs this with the same API key pair, and sends it as
  //      application/webhook+json — which express.json() leaves alone, so the
  //      raw body is still here to verify against.
  app.post("/api/livekit/webhook", express.raw({ type: "*/*" }), async (req, res) => {
    let event;
    try {
      const raw = Buffer.isBuffer(req.body) ? req.body.toString("utf8") : String(req.body ?? "");
      event = await webhooks().receive(raw, req.get("Authorization"));
    } catch {
      res.status(401).json({ message: "Bad signature" });
      return;
    }
    // Always 200 once it's verified: LiveKit retries, and a retry storm on a
    // bug of ours would be worse than a missed row.
    // An outside show's stream starting or stopping: record it, or stop. Before the reply, so it runs to the end.
    await onCaptureWebhook(event as never).catch((err) => console.error("Capture webhook failed:", err));
    // A podcaster's own stream key (StreamYard, OBS…): the same, into their Library.
    await onStreamInWebhook(event as never).catch((err) => console.error("Stream-in webhook failed:", err));
    // A Radio booking's own stream key: tag its participant so the program finds it.
    await onRadioFeedWebhook(event as never).catch((err) => console.error("Radio feed webhook failed:", err));
    // Separate tracks (Pro, 22 Dec): someone on stage joining a studio that records, or their mic coming on, gets a track; a track that ended is
    // filed. A person's track is not a recording, so it stops here; the composite carries on to be finished below.
    await onTracksJoin(event as never).catch((err) => console.error("Tracks join webhook failed:", err));
    const trackEnded = await onTracksEgressEnded(event as never).catch((err) => { console.error("Tracks egress webhook failed:", err); return null; });
    res.json({ ok: true });
    if (trackEnded === "person") return;

    if (event.event !== "egress_ended" || !event.egressInfo) return;
    const info = event.egressInfo;
    const file = info.fileResults?.[0];
    // EGRESS_COMPLETE is 3. Trust the status, not the file list: LiveKit
    // sometimes reports a completed egress with fileResults empty even though
    // the upload succeeded, so we fall back to the path we asked it to write.
    const ok = Number(info.status) === 3;
    try {
      const finished = await storage.finishRecording(info.egressId, {
        status: ok ? "Ready" : "Failed",
        url: ok && file?.filename ? String(file.filename) : "",
        // LiveKit reports duration in nanoseconds.
        durationSec: file?.duration ? Math.round(Number(file.duration) / 1_000_000_000) : 0,
        sizeBytes: file?.size ? String(file.size) : "0",
        error: ok ? "" : String(info.error ?? "The recorder stopped without saving."),
      });
      // The day's recording: every show's segment for the magazine, cut from it by the worker.
      if (ok && finished?.eventId) await planSegments(finished.eventId).catch((err) => console.error("Planning segments failed:", err));
      // A finished segment is a clip job. Queued rather than done here: the
      // work needs ffmpeg and minutes, neither of which a serverless function
      // has, so the worker picks it up.
      // A stream-in test, or one under two minutes, is kept in the Library but makes no clips.
      const skips = ok && finished?.id ? await streamInSkipsClips({ id: finished.id, durationSec: finished.durationSec ?? 0 }).catch(() => false) : true;
      if (ok && finished?.id && agentToken() && !skips) {
        await storage.setClipStatus(finished.id, "queued", "");
      }
      if (ok && finished?.id && !skips) await packageOwnStudio(finished.id);
      // The owner hears it is in their Library (once per recording; server/libraryMail.ts says what it skips).
      if (ok && finished?.id && !skips) {
        const mail = mailStudioRecordingOnce(finished).then((r) => r.sent).catch((err) => { console.error("Library email failed:", (err as Error).message); return false; });
        try { waitUntil(mail); } catch { /* not on Vercel */ }
      }
    } catch (err) {
      console.error("Couldn't record the end of egress", info.egressId, err);
    }
  });

  // Remove someone from the studio: out of the room itself, not just off the
  // list. Deleting the row alone left them connected, and their next
  // heartbeat put them straight back.
  app.delete("/api/admin/studio/participants/:id", requireAdmin, async (req, res) => {
    const id = Number(req.params.id);
    const row = await storage.getStudioParticipantById(id);
    if (row && isLiveKitConfigured()) {
      await rooms().removeParticipant(roomName(row.studioId), `p-${id}`).catch(() => {});
    }
    await storage.removeStudioParticipant(id);
    res.json({ ok: true });
  });

  // ---- Public: interest in the platform itself --------------------------------
  app.post("/api/platform-interest", async (req, res) => {
    const parsed = platformInterestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ message: fromError(parsed.error).toString() });
      return;
    }
    if (!(await requireHuman(req, res))) return;
    const row = await storage.createPlatformInterest(parsed.data);
    // Send before responding: see the note on /api/reminders. Work started
    // after the response is flushed is not guaranteed to run on serverless.
    try {
      await sendPlatformInterestEmail(parsed.data);
    } catch (err) {
      console.error("Platform interest notification failed:", err);
    }

    res.status(201).json({ ok: true, id: row.id });
  });

  app.get("/api/admin/platform-interest", requireAdmin, async (_req, res) => {
    res.json(await storage.listPlatformInterest());
  });

  // ---- Public: site settings ----------------------------------------------------
  app.get("/api/settings", async (_req, res) => {
    publicCache(res, 60);
    const out: PublicSettings = { sponsorsVisible: (await storage.getSetting("sponsorsVisible")) === "true" };
    res.json(out);
  });

  // --------------------------------------------------------- audience reach
  // What the lineup's own channels reach, for the sponsor pages. Public reads
  // a stored snapshot; only an admin pays for the upstream calls that make one.
  app.get("/api/audience/summary", async (_req, res) => {
    // Opted-in podcasters only (Social, 8 Dec): a snapshot built before that counted everyone and is not shown.
    const snap = await readPublicAudienceSnapshot();
    if (!snap) {
      noStore(res);
      res.json(null);
      return;
    }
    publicCache(res, 600);
    res.json(snap);
  });

  // "reach", not "audience": /api/admin/audience was already taken by the
  // influencers.club panel further up this file, and Express answers with the
  // first route that matches. Registering these second meant the sponsor-page
  // Refresh button was quietly calling influencers.club and spending a credit
  // per handle, while its GET returned a shape the panel could not read.
  app.post("/api/admin/reach/refresh", requireAdmin, async (req, res) => {
    try {
      const eventId = Number(req.body?.eventId) || (await storage.getFeaturedEvent())?.id;
      const snap = await buildAudienceSnapshot(eventId);
      await saveAudienceSnapshot(snap);
      res.json(snap);
    } catch (err) {
      res.status(502).json({ message: (err as Error).message });
    }
  });

  /**
   * Whether the rendered standby clip still matches the lineup.
   *
   * The poster and the watch-page listing rebuild themselves from the
   * database; the clip is a file, so it cannot. Nothing else in the product
   * would tell you it had gone stale — you would find out by watching your own
   * pre-show and counting faces.
   */
  app.get("/api/admin/standby-build", requireAdmin, async (req, res) => {
    noStore(res);
    const eventId = Number(req.query.eventId) || (await storage.getFeaturedEvent())?.id;
    const lineup = eventId
      ? (await storage.listSignups(eventId)).filter((s) => s.status !== "cancelled").length
      : 0;
    let build: { shows?: number; builtAt?: string; music?: string; url?: string } | null = null;
    try {
      const raw = await storage.getSetting("standbyBuild");
      build = raw ? JSON.parse(raw) : null;
    } catch {
      build = null;
    }
    res.json({ lineup, build, stale: !!build && typeof build.shows === "number" && build.shows !== lineup });
  });

  app.get("/api/admin/reach", requireAdmin, async (_req, res) => {
    noStore(res);
    res.json({ snapshot: await readAudienceSnapshot(), windowDays: AUDIENCE_WINDOW_DAYS });
  });

  app.get("/api/admin/settings", requireAdmin, async (_req, res) => {
    const out: PublicSettings = { sponsorsVisible: (await storage.getSetting("sponsorsVisible")) === "true" };
    res.json(out);
  });

  app.patch("/api/admin/settings", requireAdmin, async (req, res) => {
    if (typeof req.body?.sponsorsVisible === "boolean") {
      await storage.setSetting("sponsorsVisible", req.body.sponsorsVisible ? "true" : "false");
    }
    const out: PublicSettings = { sponsorsVisible: (await storage.getSetting("sponsorsVisible")) === "true" };
    res.json(out);
  });

  // ---- Admin: sponsors CRUD ------------------------------------------------------
  app.get("/api/admin/sponsors", requireAdmin, async (req, res) => {
    const featured = await storage.getFeaturedEvent();
    const eventId = Number(req.query.eventId) || featured.id;
    res.json(await storage.listSponsors(false, eventId === featured.id ? [eventId, 0] : [eventId]));
  });

  app.post("/api/admin/sponsors", requireAdmin, (req, res, next) => {
    upload.single("logo")(req, res, (err) => {
      if (err) {
        res.status(400).json({ message: err.message || "Couldn't read that logo." });
        return;
      }
      next();
    });
  }, async (req, res) => {
    const body = req.body as Record<string, string>;
    const name = String(body.name ?? "").trim();
    if (!name) {
      res.status(400).json({ message: "Give the sponsor a name." });
      return;
    }
    if (!req.file) {
      res.status(400).json({ message: "Upload a logo (PNG or SVG with a transparent background works best)." });
      return;
    }
    const parsedUrl = updateSponsorSchema.shape.url.safeParse(body.url ?? "");
    const url = parsedUrl.success ? parsedUrl.data ?? "" : "";
    try {
      const ext = (req.file.mimetype.split("/")[1] || "png").replace("svg+xml", "svg").replace("jpeg", "jpg");
      const filename = `sponsors/${Date.now()}-${crypto.randomBytes(5).toString("hex")}.${ext}`;
      const logoUrl = await uploadPhoto(filename, req.file.buffer, req.file.mimetype);
      const eventId = Number(body.eventId) || (await storage.getFeaturedEvent()).id;
      const created = await storage.createSponsor({ name, url, logoUrl, eventId });
      // Tier and package arrive as form fields alongside the upload; applying
      // them here keeps createSponsor's signature to what a logo upload needs.
      const tier = SPONSOR_TIERS.includes(body.tier as never) ? (body.tier as SponsorTier) : undefined;
      const packageId = Number(body.packageId) || 0;
      if (tier || packageId) {
        const patched = await storage.updateSponsor(created.id, {
          ...(tier ? { tier } : {}),
          ...(packageId ? { packageId } : {}),
        });
        res.status(201).json(patched ?? created);
        return;
      }
      res.status(201).json(created);
    } catch (err) {
      console.error("Sponsor logo upload failed:", err);
      res.status(500).json({ message: "Couldn't store that logo. Try again." });
    }
  });

  app.patch("/api/admin/sponsors/:id", requireAdmin, async (req, res) => {
    const parsed = updateSponsorSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ message: fromError(parsed.error).toString() });
      return;
    }
    const updated = await storage.updateSponsor(Number(req.params.id), parsed.data);
    if (!updated) {
      res.status(404).json({ message: "Sponsor not found" });
      return;
    }
    if (parsed.data.videoUrl !== undefined) await syncSponsorVideoScenes(updated.eventId || (await storage.getFeaturedEvent()).id);
    res.json(updated);
  });

  /**
   * A sponsor with a video gets a media scene in the handoff after every
   * show they sponsor: "Sponsor video · Name", right after that show's
   * segment, timed to the handoff. Taking the video away takes the scenes
   * away. Nothing is made for a sponsor without one.
   */
  async function syncSponsorVideoScenes(eventId: number): Promise<void> {
    const studio = (await storage.listStudios(eventId))[0];
    if (!studio) return;
    const companies = await storage.listSponsors(false, [eventId, 0]);
    const wanted = new Map<number, { name: string; sponsorId: number; videoUrl: string; signupId: number }>();
    for (const ss of await storage.listShowSponsors(eventId)) {
      const c = companies.find((x) => x.id === ss.sponsorId);
      if (c?.videoUrl && ss.signupId) wanted.set(ss.signupId, { name: c.name, sponsorId: c.id, videoUrl: c.videoUrl, signupId: ss.signupId });
    }
    const items = await storage.listRunOfShow(eventId);
    let scenes = await storage.listScenes(studio.id);
    const isVideoScene = (sc: SceneRow) => sc.name.startsWith("Sponsor video · ");
    // Take away the ones no longer wanted.
    for (const sc of scenes.filter(isVideoScene)) {
      const seg = items.find((r) => r.id === sc.runItemId);
      const w = seg?.signupId ? wanted.get(seg.signupId) : undefined;
      if (!w || w.videoUrl !== sc.mediaUrl) await storage.deleteScene(sc.id);
    }
    scenes = await storage.listScenes(studio.id);
    for (const w of Array.from(wanted.values())) {
      const seg = items.find((r) => r.signupId === w.signupId && r.kind === "Segment");
      if (!seg) continue;
      if (scenes.some((sc) => isVideoScene(sc) && sc.runItemId === seg.id && sc.mediaUrl === w.videoUrl)) continue;
      const segScene = scenes.find((sc) => sc.runItemId === seg.id);
      const handoff = items.find((r) => r.kind === "Handoff" && r.startAtUtc >= (seg.startAtUtc || "") && r.sortIndex > seg.sortIndex);
      const created = await storage.createScene({
        studioId: studio.id, name: `Sponsor video · ${w.name}`, sortIndex: scenes.length, kind: "media",
        mediaUrl: w.videoUrl, mediaKind: "video", mediaLabel: `${w.name} · sponsor video`,
        startAtUtc: handoff?.startAtUtc || seg.startAtUtc || "", runItemId: seg.id,
      });
      // Slot it right after the segment's own scene.
      const ids = scenes.map((sc) => sc.id);
      const at = segScene ? ids.indexOf(segScene.id) + 1 : ids.length;
      ids.splice(at, 0, created.id);
      scenes = await storage.reorderScenes(studio.id, ids);
    }
  }

  app.delete("/api/admin/sponsors/:id", requireAdmin, async (req, res) => {
    await storage.deleteSponsor(Number(req.params.id));
    res.json({ ok: true });
  });

  // ---- Sponsorship packages: price and slot count per tier ----------------------
  app.get("/api/admin/sponsor-packages", requireAdmin, async (req, res) => {
    noStore(res);
    const eventId = Number(req.query.eventId) || (await storage.getFeaturedEvent()).id;
    res.json(await storage.listSponsorPackages(eventId));
  });

  app.post("/api/admin/sponsor-packages", requireAdmin, async (req, res) => {
    const parsed = upsertSponsorPackageSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ message: fromError(parsed.error).toString() });
      return;
    }
    const eventId = Number(req.body?.eventId) || (await storage.getFeaturedEvent()).id;
    res.status(201).json(await storage.createSponsorPackage(eventId, parsed.data));
  });

  app.patch("/api/admin/sponsor-packages/:id", requireAdmin, async (req, res) => {
    const parsed = upsertSponsorPackageSchema.partial().safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ message: fromError(parsed.error).toString() });
      return;
    }
    // .partial() makes every key optional but does NOT stop .default() filling
    // the ones you left out — so a PATCH of {checkoutUrl} came back carrying
    // price: 0 and wrote it. Sending one field quietly reset the rest of the
    // row, which on a sponsorship package means a $10,000 tier advertising
    // itself as free. Only keys the caller actually sent are applied.
    const sent = Object.fromEntries(
      Object.entries(parsed.data).filter(([k]) => Object.prototype.hasOwnProperty.call(req.body ?? {}, k)),
    );
    if (Object.keys(sent).length === 0) {
      res.status(400).json({ message: "Nothing to update." });
      return;
    }
    const updated = await storage.updateSponsorPackage(Number(req.params.id), sent);
    if (!updated) {
      res.status(404).json({ message: "Package not found" });
      return;
    }
    res.json(updated);
  });

  app.delete("/api/admin/sponsor-packages/:id", requireAdmin, async (req, res) => {
    await storage.deleteSponsorPackage(Number(req.params.id));
    res.json({ ok: true });
  });

  app.get("/api/signups", async (req, res) => {
    publicCache(res);
    let eventId = req.query.eventId ? Number(req.query.eventId) : undefined;
    if (!eventId) {
      const featured = await storage.getFeaturedEvent();
      eventId = featured.id;
    }
    const rows = await storage.listSignups(eventId);
    // A booking parked past the end of the day — the organisers' own, for
    // seeing the dashboard as a podcaster — is not on the public lineup.
    const ev = await storage.getEventById(eventId);
    const totalSlots = ev ? Math.floor((ev.durationHours * 60) / ev.slotMinutes) : Infinity;
    const live = rows.filter((r) => r.status !== "cancelled" && r.slotIndex < totalSlots);
    const sponsors = await sponsorsBySignup(eventId);
    const out = (await withCoHosts(live.map(toPublicSignup), live)).map((r) => {
      const sp = sponsors.get(r.id);
      return sp ? { ...r, sponsor: { id: sp.id, name: sp.name, logoUrl: sp.logoUrl, url: sp.url } } : r;
    });
    res.json(out);
  });

  // ---- Host (podcaster, logged in): claim a slot. Reuses their saved profile
  //      (name, photo, etc.) instead of asking for it again — a plain JSON
  //      body with just eventId + slotIndex is all that's needed here now.
  /**
   * The "you're on the schedule" email for one signup. Shared by booking and
   * by the admin resend, so the two can never drift apart. Returns whether
   * Resend accepted it, and never throws.
   */
  async function sendSignupConfirmation(signup: SignupRow, event: EventRow, origin: string): Promise<boolean> {
    try {
      const tz = signup.timezone || "America/New_York";
      const onAir = onAirFor(event, signup.slotIndex, signup.slotSpan);
      const id = await sendConfirmationEmail({
        to: signup.email,
        hostName: signup.hostName,
        podcastName: signup.podcastName,
        eventName: event.name,
        onAirStartLabel: formatDateTimeInZone(onAir.start, tz),
        onAirEndLabel: formatTimeInZone(onAir.end, tz),
        // MilitaryVoices Radio runs on Eastern time: said plainly beside theirs, so nobody books the wrong half hour.
        timezoneLabel: event.slug.startsWith("digital-experience") && tz !== "America/New_York"
          ? `${zoneAbbrev(onAir.start, tz)}, which is ${formatTimeInZone(onAir.start, "America/New_York")} ${zoneAbbrev(onAir.start, "America/New_York")}`
          : zoneAbbrev(onAir.start, tz),
        agendaUrl: `${origin}${schedulePath(event)}`,
        calendar: calendarLinksFor(signup, event, origin),
        // MilitaryVoices Radio's own look, not the Marathon's.
        ...(event.slug.startsWith("digital-experience") ? { banner: `${origin}/dx/email.jpg?v=io`, dx: {
          shareUrl: `${origin}/radio/book?show=${signup.id}`,
          // A recorded booking: where to upload, and how long it can run (Andrew, 1 Dec: "Later, with reminders").
          ...(isRecorded(signup) ? { recorded: { boothUrl: `${origin}/booth/${signup.id}`, maxMinutes: onAirSecOf(event, signup) / 60 } } : {}),
        } } : {}),
      });
      if (id) await storage.recordCadenceSend(event.id, "confirmation", signup.email, id).catch(() => {});
      return !!id;
    } catch (err) {
      console.error("Failed to send signup confirmation email:", err);
      return false;
    }
  }

  /**
   * Tell the organiser a slot went. Never throws and never blocks the booking:
   * a podcaster's confirmation matters more than our own notification.
   */
  async function notifyOrganiserOfBooking(
    signup: SignupRow,
    event: EventRow,
    origin: string,
    taken: number,
    total: number,
  ): Promise<void> {
    const to = (process.env.SIGNUP_NOTIFY_EMAIL || "appletonab@gmail.com").trim();
    if (!to) return;
    // Also notify Riccoh so he knows every time a podcaster signs up.
    const RICCOH_EMAIL = "riccoh.player@drphil.tv";
    try {
      const onAir = onAirFor(event, signup.slotIndex, signup.slotSpan);
      const tz = signup.timezone || "America/New_York";
      await sendBookingAlert({
        to,
        podcastName: signup.podcastName,
        hostName: signup.hostName,
        podcasterEmail: signup.email,
        eventName: event.name,
        onAirLabel: `${formatDateTimeInZone(onAir.start, tz)} ${zoneAbbrev(onAir.start, tz)}`,
        format: signup.showFormat,
        needsInterviewer: signup.needsInterviewer,
        taken,
        total,
        adminUrl: `${origin}/admin`,
      });
      if (to.toLowerCase() !== RICCOH_EMAIL) {
        await sendBookingAlert({
          to: RICCOH_EMAIL,
          podcastName: signup.podcastName,
          hostName: signup.hostName,
          podcasterEmail: signup.email,
          eventName: event.name,
          onAirLabel: `${formatDateTimeInZone(onAir.start, tz)} ${zoneAbbrev(onAir.start, tz)}`,
          format: signup.showFormat,
          needsInterviewer: signup.needsInterviewer,
          taken,
          total,
          adminUrl: `${origin}/admin`,
        });
      }
    } catch (err) {
      console.error("Failed to send the booking alert:", err);
    }
  }

  // MilitaryVoices Radio: its own page and booking, on these same events underneath.
  registerBooth(app);
  registerDigitalExperience(app, { requireHostSession, upload, savePhoto: enhanceAndSavePhoto, sendConfirmation: sendSignupConfirmation, notifyOrganiser: notifyOrganiserOfBooking, calendarFor: calendarLinksFor });

  app.post("/api/signups", requireHostSession, async (req, res) => {
    const email = (req as any).hostEmail as string;
    const profile = await storage.getProfileByEmail(email);
    if (!profile || !profile.hostName || !profile.photoUrl) {
      res.status(400).json({ message: "Set up your podcaster profile before claiming a slot." });
      return;
    }

    const body = req.body as Record<string, unknown>;
    const featured = await storage.getFeaturedEvent();
    const eventId = body.eventId ? Number(body.eventId) : featured.id;
    // A member's "Just me" event has no slots to claim (24 Nov).
    if (body.eventId && (await storage.getEventById(eventId))?.kind === "me") {
      res.status(400).json({ message: "That event doesn't take bookings." });
      return;
    }

    // The show belongs to the event, so that is where the name, the format
    // and the artwork come from — not the profile.
    const show = await storage.getEventShow(email, eventId);
    if (!show || !show.showName) {
      res.status(400).json({ message: "Set up your show for this event before claiming a slot." });
      return;
    }

    const raw = {
      eventId,
      slotIndex: Number(body.slotIndex),
      podcastName: show.showName,
      hostName: profile.hostName,
      email,
      phone: profile.phone,
      numPeople: profile.numPeople,
      hasVideoIntro: profile.hasVideoIntro,
      hasVideoOutro: profile.hasVideoOutro,
      hasSlides: profile.hasSlides,
      hasImages: profile.hasImages,
      // From the show, not the profile: the interview need belongs to this
      // event, and the flow sets the show up before claiming — reading the
      // profile here wrote a stale false over what they had just chosen.
      needsInterviewer: show.showFormat === "live" && show.interviewNeed === "interview_me",
      socialLinks: profile.socialLinks,
      rssUrl: profile.rssUrl,
      youtubeUrl: profile.youtubeUrl,
      socialAccounts: profile.socialAccounts,
      showFormat: show.showFormat,
      recordingUrl: show.recordingUrl,
      introStyle: show.introStyle,
      branch: profile.branch,
      serviceStatus: profile.serviceStatus,
      recordingMode: profile.recordingMode,
      postEdits: profile.postEdits,
      streamPlatform: profile.streamPlatform,
      streamPlatformOther: profile.streamPlatformOther,
      notes: profile.notes,
      timezone: typeof body.timezone === "string" ? body.timezone : "",
      photoUrl: show.imageUrl || profile.photoUrl,
    };

    const parsed = insertSignupSchema.safeParse(raw);
    if (!parsed.success) {
      res.status(400).json({ message: fromError(parsed.error).toString() });
      return;
    }

    const event = await storage.getEventById(parsed.data.eventId);
    if (!event) {
      res.status(400).json({ message: "That event no longer exists." });
      return;
    }
    // Radio switched off: no new booking by this way in either, invite link or not.
    if ((await radioOff()) && (await dxEventIds()).includes(event.id)) {
      res.status(409).json({ off: true, message: OFF_LINE });
      return;
    }

    // Closed beats every other reason a slot might look takeable. "Full" is
    // arithmetic and undoes itself the moment somebody cancels — which is
    // exactly the case this exists for, because by then the running order has
    // been printed, mailed and rehearsed against, and a freed slot is a hole
    // in the schedule rather than an opening. Checked on the server because
    // the picker can be a stale tab.
    // One person can be let through a closed lineup: the admin makes an
    // invite link, and a claim that carries its code is taken as if the
    // lineup were open. Everyone else still sees a closed door.
    const invite = typeof body.invite === "string" ? body.invite.trim() : "";
    const inviteCode = event.closed ? (await storage.getSetting(`lineup_invite:${event.id}`)) ?? "" : "";
    const invited = !!invite && !!inviteCode && invite === inviteCode;
    if (event.closed && !invited) {
      res.status(409).json({
        message: "The lineup for this event is closed — no more slots are being taken.",
      });
      return;
    }
    const totalSlots = Math.floor((event.durationHours * 60) / event.slotMinutes);
    if (parsed.data.slotIndex >= totalSlots) {
      res.status(400).json({ message: "That slot doesn't exist on the current schedule." });
      return;
    }

    // Daytime is live-only. Checked here rather than trusted from the picker,
    // which can be stale by the time the click lands. Slots already held by a
    // pre-recorded show keep them — this only governs new claims.
    if (
      parsed.data.showFormat !== "live" &&
      isLiveOnlySlot(event.startAtUtc, event.slotMinutes, parsed.data.slotIndex)
    ) {
      res.status(400).json({
        message: `Slots between ${LIVE_ONLY_LABEL} have to be broadcast live. Pick an evening or overnight time, or switch your show to "Go live".`,
      });
      return;
    }

    const existing = await storage.getSignupBySlot(parsed.data.eventId, parsed.data.slotIndex);
    if (existing && existing.status !== "cancelled") {
      // Tell them apart. Posting the slot you already hold is a double-submit
      // or a stale tab, not a race — saying "someone else took it" sends
      // someone off hunting for a new time they don't need.
      const mine = existing.email.trim().toLowerCase() === email;
      res.status(409).json({
        message: mine
          ? "You already hold this slot — it's yours. Refresh your dashboard to see it."
          : "That slot was just claimed by someone else. Pick another.",
      });
      return;
    }

    // One active slot per podcaster per event. The dashboard swaps by
    // releasing first; anything else gets a clear message.
    const mineActive = (await storage.listSignups(parsed.data.eventId)).filter(
      (s) => s.status !== "cancelled" && s.email.trim().toLowerCase() === email,
    );
    if (mineActive.length > 0) {
      res.status(409).json({ message: "You already hold a slot on this event. Release it from your dashboard to pick a different time." });
      return;
    }

    const created = await storage.createSignup(parsed.data);
    const origin = `${req.protocol}://${req.get("host")}`;

    // Send before responding: see the note on /api/reminders. Work started
    // after the response is flushed is not guaranteed to run on serverless.
    // Both together, so telling the organiser costs no extra wait.
    const totalSlotCount = Math.floor((event.durationHours * 60) / event.slotMinutes);
    const takenCount = (await storage.listSignups(event.id)).filter((x) => x.status !== "cancelled").length;
    await Promise.allSettled([
      sendSignupConfirmation(created, event, origin),
      notifyOrganiserOfBooking(created, event, origin, takenCount, totalSlotCount),
    ]);

    res.status(201).json(toPublicSignup(created));
  });

  /** Resend a booking confirmation. For "I never got the email", which will
   *  happen regardless of how well delivery works. */
  app.post("/api/admin/signups/:id/resend-confirmation", requireAdmin, async (req, res) => {
    const signup = await storage.getSignupById(Number(req.params.id));
    if (!signup || signup.status === "cancelled") {
      res.status(404).json({ message: "No such booking." });
      return;
    }
    const event = await storage.getEventById(signup.eventId);
    if (!event) {
      res.status(404).json({ message: "That event no longer exists." });
      return;
    }
    const sent = await sendSignupConfirmation(signup, event, `${req.protocol}://${req.get("host")}`);
    res.json({ sent, to: signup.email, podcastName: signup.podcastName });
  });

  // ---- Public: download a personal calendar reminder for a slot --------------
  app.get("/api/signups/:id/calendar.ics", async (req, res) => {
    const id = Number(req.params.id);
    const signup = await storage.getSignupById(id);
    if (!signup || signup.status === "cancelled") {
      res.status(404).json({ message: "Signup not found" });
      return;
    }
    const event = (await storage.getEventById(signup.eventId)) ?? (await storage.getFeaturedEvent());
    const { start, end } = slotWindow(event, signup.slotIndex, signup.slotSpan);
    const tz = signup.timezone || "America/New_York";
    const onAir = onAirFor(event, signup.slotIndex, signup.slotSpan);
    const bufferNote =
      event.bufferMinutes > 0
        ? ` (on air ${formatTimeInZone(onAir.start, tz)}–${formatTimeInZone(onAir.end, tz)} ${tz}${event.bufferPosition === "both" ? `; the station's ${event.bufferMinutes / 2}-minute intro plays before you and its outro after` : `, with a ${event.bufferMinutes}-minute buffer ${event.bufferPosition} for sponsor/transition`})`
        : "";
    const evName = event.name.trim();
    const onThe = /^militaryvoices/i.test(evName) ? evName : `MilitaryVoices.io ${evName}`;

    const ics = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      `PRODID:-//MilitaryVoices.io//${icsEscape(evName)}//EN`,
      "CALSCALE:GREGORIAN",
      "BEGIN:VEVENT",
      `UID:militaryvoice-signup-${signup.id}@militaryvoice.ai`,
      `DTSTAMP:${toIcsUtcStamp(new Date())}`,
      `DTSTART:${toIcsUtcStamp(start)}`,
      `DTEND:${toIcsUtcStamp(end)}`,
      `SUMMARY:${icsEscape(`${signup.podcastName} — ${onThe}`)}`,
      `DESCRIPTION:${icsEscape(`${signup.hostName} is live on the ${onThe}. Tune in!${bufferNote}`)}`,
      "END:VEVENT",
      "END:VCALENDAR",
    ].join("\r\n");

    res.setHeader("Content-Type", "text/calendar; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="militaryvoice-${signup.id}.ics"`);
    res.send(ics);
  });

  // ---- Public: a fan asks to be emailed a reminder before a slot goes live ---
  app.post("/api/reminders", async (req, res) => {
    const parsed = insertReminderSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ message: fromError(parsed.error).toString() });
      return;
    }
    if (!(await requireHuman(req, res))) return;
    const signup = await storage.getSignupById(parsed.data.signupId);
    if (!signup || signup.status === "cancelled") {
      res.status(404).json({ message: "That slot couldn't be found." });
      return;
    }
    const created = await storage.createReminder(parsed.data);
    // Send before responding. On serverless the function can be frozen the
    // instant the response is flushed, so work started after res.json() is not
    // guaranteed to run — which is exactly why awaited login codes arrived and
    // these never did. Still non-fatal: a mail failure must not fail the action.
    try {
      const event = (await storage.getEventById(signup.eventId)) ?? (await storage.getFeaturedEvent());
      const tz = parsed.data.timezone || "America/New_York";
      const { start } = slotWindow(event, signup.slotIndex);
      const onAir = onAirWindowServer(start, event.onAirMinutes, event.bufferMinutes, event.bufferPosition);
      const origin = `${req.protocol}://${req.get("host")}`;
      await sendReminderConfirmationEmail({
        to: parsed.data.email,
        name: parsed.data.name,
        podcastName: signup.podcastName,
        hostName: signup.hostName,
        eventName: event.name,
        whenLabel: formatDateTimeInZone(onAir.start, tz),
        timezoneLabel: zoneAbbrev(onAir.start, tz),
        agendaUrl: `${origin}/agenda`,
        calendar: calendarLinksFor(signup, event, origin),
        wantsText: !!parsed.data.phone,
      });
    } catch (err) {
      console.error("Failed to send reminder confirmation email:", err);
    }

    // Tell the podcaster. A contact is the one result the share card
    // produces, and it used to land silently in a table at the bottom of a
    // page. At most one note an hour per show: the fifth fan in ten minutes
    // is good news, not five emails.
    try {
      const hourAgo = Date.now() - 3600_000;
      const recent = (await storage.listReminders()).filter(
        (r) => r.signupId === signup.id && r.id !== created.id && Date.parse(r.createdAt) > hourAgo,
      );
      if (!recent.length && signup.email.includes("@")) {
        const escapeHtml = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
        const total = (await storage.listReminders()).filter((r) => r.signupId === signup.id).length;
        const who = parsed.data.name?.trim() || parsed.data.email;
        const origin = `${req.protocol}://${req.get("host")}`;
        const first = (signup.hostName || "").trim().split(/\s+/)[0] || "there";
        await sendOneOffEmail({ kind: "reminder-notice",
          to: signup.email,
          subject: `${who} asked to be reminded about ${signup.podcastName}`,
          text: `${first},\n\n${who} just asked us to remind them when ${signup.podcastName} is on. That's ${total} ${total === 1 ? "person" : "people"} so far. They get the reminder from us; the list is yours, under Contacts on your dashboard.\n\n${origin}/host/dashboard/contacts`,
          html: emailShell({
            banner: EMAIL_BANNERS.podcasters,
            eyebrow: "The Podcast Marathon · 5 October",
            heading: "Somebody wants a reminder",
            body: `<p>${escapeHtml(first)},</p>
<p><strong>${escapeHtml(who)}</strong> just asked us to remind them when <strong>${escapeHtml(signup.podcastName)}</strong> is on. That's ${total} ${total === 1 ? "person" : "people"} so far.</p>
<p>They get the reminder from us; the list is yours, under <strong>Contacts</strong> on your dashboard.</p>`,
            cta: { href: `${origin}/host/dashboard/contacts`, label: "See your contacts" },
          }),
        });
      }
    } catch (err) {
      console.error("Failed to tell the podcaster about a reminder:", err);
    }

    res.status(201).json({ id: created.id });
  });

  // ---- Admin: auth check ------------------------------------------------------
  app.post("/api/admin/login", async (req, res) => {
    if (sharedPasswordRetired()) {
      res.status(410).json({ message: "Password sign-in is retired. Sign in with the emailed code." });
      return;
    }
    if (!(await sharedPasswordOk(req.body?.password))) {
      res.status(401).json({ message: "Incorrect password" });
      return;
    }
    res.json({ ok: true });
  });

  // ---- Admin: all events (for the events management screen) ------------------
  app.get("/api/admin/events", requireAdmin, async (req, res) => {
    const rows = await storage.listEvents();
    const only: number[] | undefined = (req as any).eventAdmin ? (req as any).studioHostEvents : undefined;
    res.json(rows.filter((e) => (!only || only.includes(e.id)) && e.occasion !== "Personal studio").map(toPublicEvent));
  });

  app.post("/api/admin/events", requireAdmin, async (req, res) => {
    const parsed = insertEventSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ message: fromError(parsed.error).toString() });
      return;
    }
    try {
      const created = await storage.createEvent(parsed.data);
      res.status(201).json(toPublicEvent(created));
    } catch (err: any) {
      console.error("Couldn't create event:", err);
      const dup = /duplicate key|unique/i.test(String(err?.message ?? ""));
      res.status(dup ? 409 : 500).json({
        message: dup
          ? "That slug is already taken, or the save collided with another. Change the slug or try once more."
          : "The event didn't save. Try once more; if it fails again, tell us.",
      });
    }
  });

  /**
   * The invite link: one link that gets one person through a closed lineup.
   * Make it, send it, and clear it once they are on. The code lives in a
   * site setting per event, so closing and reopening the lineup keeps it.
   */
  const inviteUrl = (eventId: number, code: string) => (code ? `${PUBLIC_ORIGIN}/schedule?invite=${code}#schedule` : "");
  app.get("/api/admin/events/:id/invite", requireAdmin, async (req, res) => {
    noStore(res);
    const id = Number(req.params.id);
    res.json({ url: inviteUrl(id, (await storage.getSetting(`lineup_invite:${id}`)) ?? "") });
  });
  app.post("/api/admin/events/:id/invite", requireAdmin, async (req, res) => {
    const id = Number(req.params.id);
    const code = crypto.randomBytes(6).toString("hex");
    await storage.setSetting(`lineup_invite:${id}`, code);
    res.json({ url: inviteUrl(id, code) });
  });
  app.delete("/api/admin/events/:id/invite", requireAdmin, async (req, res) => {
    const id = Number(req.params.id);
    await storage.setSetting(`lineup_invite:${id}`, "");
    res.json({ url: "" });
  });

  app.put("/api/admin/events/:id", requireAdmin, async (req, res) => {
    const id = Number(req.params.id);
    const parsed = updateEventSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ message: fromError(parsed.error).toString() });
      return;
    }
    // Hiding the site's own front door would 404 the homepage, the agenda and
    // the watch page for everyone. Refused here rather than in the browser, so
    // it holds however the call arrives.
    if (parsed.data.visible === false) {
      const current = await storage.getEventById(id);
      if (current?.isFeatured) {
        res.status(409).json({
          message:
            "This is the live-site event — hiding it would take the homepage down with it. Make another event the live-site event first, then hide this one.",
        });
        return;
      }
    }
    const updated = await storage.updateEvent(id, parsed.data);
    if (!updated) {
      res.status(404).json({ message: "Event not found" });
      return;
    }
    res.json(toPublicEvent(updated));
  });

  // ---- Admin: full event settings (alias for the currently featured event) ---
  // Note: adminPassword is intentionally stripped from the response even though
  // this route requires auth — it should never round-trip back to the browser.
  app.get("/api/admin/event", requireAdmin, async (_req, res) => {
    const event = await storage.getFeaturedEvent();
    res.json(toPublicEvent(event));
  });

  app.put("/api/admin/event", requireAdmin, async (req, res) => {
    const parsed = updateEventSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ message: fromError(parsed.error).toString() });
      return;
    }
    const featured = await storage.getFeaturedEvent();
    const updated = await storage.updateEvent(featured.id, parsed.data);
    res.json(toPublicEvent(updated!));
  });

  // ---- Admin: full signups list (with contact info) ---------------------------
  app.get("/api/admin/signups", requireAdmin, async (req, res) => {
    const eventId = req.query.eventId ? Number(req.query.eventId) : undefined;
    const rows = await storage.listSignups(eventId);
    // Whether their slot also goes out on their own channel is a show-day fact
    // the producer needs, and it lived only in each host's own dashboard —
    // there was no way to see who had done it and who hadn't.
    const channels = new Map(
      (await storage.listYoutubeAccounts()).map((a) => [a.email.trim().toLowerCase(), a]),
    );
    const keys = new Set<string>();
    for (const r of rows) { const e = r.email.trim().toLowerCase(); if (e && !keys.has(e) && (await getYoutubeKey(e).catch(() => ""))) keys.add(e); }
    res.json(
      rows.map((r) => {
        const yt = channels.get(r.email.trim().toLowerCase());
        const key = keys.has(r.email.trim().toLowerCase());
        return { ...r, youtubeConnected: key || !!yt, youtubeChannelTitle: key ? "stream key" : yt?.channelTitle ?? "" };
      }),
    );
  });

  /**
   * Move a set of bookings to new slots, all or nothing.
   *
   * There was no way to reschedule at all — only cancel and delete — so
   * reshaping a day meant deleting real bookings and making them again, which
   * loses everything attached to them and re-fires confirmations at people who
   * did nothing wrong.
   */
  app.post("/api/admin/events/:id/reschedule", requireAdmin, async (req, res) => {
    const eventId = Number(req.params.id);
    const parsed = z
      .object({
        moves: z
          .array(z.object({ id: z.number().int().positive(), slotIndex: z.number().int().min(0) }))
          .min(1)
          .max(200),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ message: fromError(parsed.error).toString() });
      return;
    }
    // Two bookings sent to one slot is a caller bug, and finding out after the
    // write means an unpickable running order.
    const targets = parsed.data.moves.map((m) => m.slotIndex);
    if (new Set(targets).size !== targets.length) {
      res.status(400).json({ message: "Two bookings were sent to the same slot." });
      return;
    }
    try {
      res.json({ moved: await storage.moveSignupSlots(eventId, parsed.data.moves) });
    } catch (err) {
      console.error("Reschedule failed:", err);
      res.status(502).json({ message: "Couldn't apply the new running order — nothing was changed." });
    }
  });

  /** Tell the team a slot just opened: who, when it airs, and how. */
  async function slotReleased(sg: { podcastName: string; hostName: string; email: string; slotIndex: number; eventId: number }, how: string) {
    const ev = await storage.getEventById(sg.eventId).catch(() => undefined);
    const when = ev ? new Intl.DateTimeFormat("en-US", { weekday: "short", hour: "numeric", minute: "2-digit", timeZone: "America/New_York" }).format(new Date(Date.parse(ev.startAtUtc) + sg.slotIndex * ev.slotMinutes * 60_000)) : `slot ${sg.slotIndex}`;
    await slackNote(`:warning: Slot opened: ${when} ET. ${sg.hostName.trim()} (${sg.podcastName.trim()}, ${sg.email}) ${how}.`, { label: "Open the lineup", url: "/admin" });
  }

  app.patch("/api/admin/signups/:id/cancel", requireAdmin, async (req, res) => {
    const id = Number(req.params.id);
    const updated = await storage.cancelSignup(id);
    if (!updated) {
      res.status(404).json({ message: "Signup not found" });
      return;
    }
    void slotReleased(updated, `cancelled by ${getAdminEmail(req) ?? "an admin"}`);
    res.json(updated);
  });

  /**
   * Put a booking in a slot: an organiser moving someone, or bringing back a
   * cancelled booking into a slot that has come free. The slot must be empty.
   * The run of show and scenes for that slot follow the booking, so the
   * control room and the green room name the right person.
   */
  app.post("/api/admin/signups/:id/place", requireAdmin, async (req, res) => {
    const id = Number(req.params.id);
    const slotIndex = Number(req.body?.slotIndex);
    const showFormat = req.body?.showFormat === "prerecorded" || req.body?.showFormat === "live" ? req.body.showFormat : undefined;
    const sg = await storage.getSignupById(id);
    if (!sg) return res.status(404).json({ message: "No such booking." });
    const ev = await storage.getEventById(sg.eventId);
    if (!ev || !Number.isInteger(slotIndex) || slotIndex < 0 || slotIndex >= Math.floor((ev.durationHours * 60) / ev.slotMinutes)) return res.status(400).json({ message: "That slot isn't on the schedule." });
    const holder = (await storage.listSignups(sg.eventId)).find((x) => x.status !== "cancelled" && x.slotIndex === slotIndex && x.id !== id);
    if (holder) return res.status(409).json({ message: `${holder.hostName} has that slot. Cancel or move them first.` });
    const placed = await storage.placeSignup(id, slotIndex, showFormat);
    if (showFormat) await storage.upsertEventShow(sg.email.trim().toLowerCase(), sg.eventId, { showFormat });
    // The slot's rows in the run of show and their scenes now carry this booking.
    const start = Date.parse(ev.startAtUtc) + slotIndex * ev.slotMinutes * 60_000;
    const end = start + ev.slotMinutes * 60_000;
    const show = (sg.podcastName.trim() || sg.hostName).trim();
    const studio = (await storage.listStudios(sg.eventId))[0];
    const scenes = studio ? await storage.listScenes(studio.id) : [];
    for (const r of await storage.listRunOfShow(sg.eventId)) {
      const t = r.startAtUtc ? Date.parse(r.startAtUtc) : NaN;
      if (!(t >= start && t < end) || (r.kind !== "Intro" && r.kind !== "Segment")) continue;
      const title = r.kind === "Intro" ? `Intro to ${show} — ${sg.hostName}` : `${show} — ${sg.hostName}`;
      const segPatch = r.kind === "Segment" ? { mediaUrl: "", mediaLabel: "", notes: showFormat === "prerecorded" ? `PRE-RECORDED — roll the episode. Waiting on ${sg.hostName.split(/\s+/)[0]}'s file.` : "" } : {};
      await storage.updateRunItem(r.id, { signupId: id, title, ...segPatch } as any);
      for (const sc of scenes.filter((x) => x.runItemId === r.id && !x.name.startsWith("Sponsor video · "))) {
        await storage.updateScene(sc.id, { name: title, thumbUrl: "", ...(r.kind === "Segment" ? { mediaUrl: "", mediaLabel: "", kind: "camera" } : {}) } as any);
      }
    }
    res.json(placed);
  });

  app.delete("/api/admin/signups/:id", requireAdmin, async (req, res) => {
    const id = Number(req.params.id);
    await storage.deleteSignup(id);
    res.json({ ok: true });
  });

  // ---- Admin: fans who asked to be emailed a reminder --------------------------
  app.get("/api/admin/reminders", requireAdmin, async (_req, res) => {
    const [reminderRows, signupRows] = await Promise.all([storage.listReminders(), storage.listSignups()]);
    const signupsById = new Map(signupRows.map((s) => [s.id, s]));
    const enriched = reminderRows.map((r) => {
      const signup = signupsById.get(r.signupId);
      return {
        id: r.id,
        email: r.email,
        createdAt: r.createdAt,
        signupId: r.signupId,
        podcastName: signup?.podcastName ?? "(deleted signup)",
        hostName: signup?.hostName ?? "",
      };
    });
    res.json(enriched);
  });

  // ---- Admin: CSV export (query-string auth so it works as a plain link) ------
  app.get("/api/admin/export.csv", requireAdmin, async (_req, res) => {
    const rows = await storage.listSignups();
    const header = [
      "slot_index",
      "podcast_name",
      "host_name",
      "email",
      "phone",
      "num_people",
      "video_intro",
      "video_outro",
      "slides",
      "images",
      "needs_interviewer",
      "social_links",
      "notes",
      "status",
      "created_at",
    ];
    const escape = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const lines = [header.join(",")];
    for (const r of rows) {
      lines.push(
        [
          r.slotIndex,
          r.podcastName,
          r.hostName,
          r.email,
          r.phone,
          r.numPeople,
          r.hasVideoIntro,
          r.hasVideoOutro,
          r.hasSlides,
          r.hasImages,
          r.needsInterviewer,
          r.socialLinks,
          r.notes,
          r.status,
          r.createdAt,
        ]
          .map(escape)
          .join(",")
      );
    }
    res.setHeader("Content-Type", "text/csv");
    res.setHeader("Content-Disposition", "attachment; filename=militaryvoice-signups.csv");
    res.send(lines.join("\n"));
  });

  // ---- Host: request a typed sign-in code -------------------------------------
  // ---- Help chat -----------------------------------------------------------------
  //      One route answers from the knowledge in server/help.ts; the other
  //      hands the visitor to a person by email. Both are public, so: a per-IP
  //      cap on the model route, Turnstile on the email route.
  const helpHits = new Map<string, number[]>();
  function helpRateLimited(req: Request): boolean {
    const ip = (String(req.headers["x-forwarded-for"] || "").split(",")[0] || req.ip || "?").trim();
    const now = Date.now();
    const recent = (helpHits.get(ip) ?? []).filter((t) => now - t < 10 * 60_000);
    recent.push(now);
    helpHits.set(ip, recent);
    return recent.length > 25;
  }

  app.get("/api/help/config", (_req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.json({ agent: isHelpAgentConfigured() });
  });

  app.post("/api/help/chat", async (req, res) => {
    if (!isHelpAgentConfigured()) {
      res.json({ text: "Our helper is offline at the moment — leave your question and we'll email you back.", handoff: true });
      return;
    }
    if (helpRateLimited(req)) {
      res.status(429).json({ message: "That's a lot of questions at once. Give it a few minutes, or leave your email and we'll write back." });
      return;
    }
    const raw = Array.isArray(req.body?.messages) ? req.body.messages : [];
    const turns: HelpTurn[] = raw
      .slice(-12)
      .map((m: any) => ({ role: m?.role === "assistant" ? "assistant" : "user", content: String(m?.content ?? "").slice(0, 1500).trim() }))
      .filter((m: HelpTurn) => m.content.length > 0);
    if (turns.length === 0 || turns[turns.length - 1].role !== "user") {
      res.status(400).json({ message: "Ask something first." });
      return;
    }
    try {
      const event = await storage.getFeaturedEvent();
      const taken = (await storage.listSignups(event.id)).filter((x) => x.status !== "cancelled").length;
      const total = Math.floor((event.durationHours * 60) / event.slotMinutes);
      // Signed in: Alex also knows their own account, read-only (PM 18 Dec, Andrew: "Yes, do both"). Signed out: help articles only.
      const asker = askerEmail(req);
      const facts = asker ? await accountFactsFor(asker).catch((e) => { console.error("account facts:", (e as Error).message); return ""; }) : "";
      const out = await answerHelp(turns, { event, taken, total, agenda: await runningOrderText(event), learned: [await learnedForAlex().catch(() => ""), (await radioOff()) ? RADIO_OFF_NOTE : ""].filter(Boolean).join("\n\n"), account: facts ? `${ACCOUNT_RULES}\n\n${facts}` : "" });
      // Watch-page questions go to Michael's Watch tab, for the record (saved
      // before answering: a serverless function stops once it has replied).
      if (req.body?.page === "/watch") await logWatchChat(turns[turns.length - 1].content, String((out as { text?: string }).text ?? "")).catch((e) => console.error("watch log:", e));
      // Not sure: Alex checks with the team live (the chat waits on the answer), unless it's money,
      // legal, press or a complaint, which only ever get "someone will get back to you".
      // Every question goes in the log (Andrew, 21 Dec 2026), before replying: a serverless function stops once it has.
      const logged = { question: turns[turns.length - 1].content, page: String(req.body?.page ?? ""), surface: "alex" as const, signedIn: !!asker };
      if (out.handoff && !out.sensitive) {
        if (req.body?.canWait === true) {
          const q = await openQuestion({ turns, page: String(req.body?.page ?? ""), email: askerEmail(req) });
          await logQuestion({ ...logged, answer: CHECKING, outcome: "handed_off", questionId: q.id });
          res.json({ text: CHECKING, handoff: false, waiting: q.token, waitSec: WAIT_MS / 1000 });
          return;
        }
        await logQuestion({ ...logged, answer: GET_BACK, outcome: "handed_off" });
        res.json({ text: GET_BACK, handoff: true });
        return;
      }
      await logQuestion({ ...logged, answer: out.text, outcome: out.sensitive ? "private" : out.text.includes(OTHERS_PRIVATE_LINE) ? "refused" : "knew" });
      res.json({ text: out.text, handoff: out.handoff, ...(out.actions ? { actions: out.actions } : {}) });
    } catch (err) {
      await logQuestion({ question: turns[turns.length - 1].content, page: String(req.body?.page ?? ""), surface: "alex", signedIn: !!askerEmail(req), outcome: "failed" });
      console.error("help chat failed:", (err as Error).message);
      res.json({ text: "I couldn't reach my notes just now. Leave your email and someone will get back to you as soon as possible.", handoff: true });
    }
  });

  app.post("/api/help/handoff", async (req, res) => {
    const name = String(req.body?.name ?? "").trim().slice(0, 120);
    const email = String(req.body?.email ?? "").trim().toLowerCase().slice(0, 200);
    const question = String(req.body?.question ?? "").trim().slice(0, 2000);
    const transcript = String(req.body?.transcript ?? "").trim().slice(0, 8000);
    const page = String(req.body?.page ?? "").trim().slice(0, 300);
    if (!email.includes("@") || !question) {
      res.status(400).json({ message: "We need your email and the question." });
      return;
    }
    if (!(await requireHuman(req, res))) return;
    const row = await storage.createHelpRequest({ name, email, question, transcript, page });
    const to = (process.env.SIGNUP_NOTIFY_EMAIL || "appletonab@gmail.com").trim();
    const sent = await sendHelpRequestAlert({ to, name, email, question, transcript, page });
    // Into Mail's Needs a reply, and Alex writes to them straight away: they asked for a
    // person, so they hear from us now, not whenever someone next opens the inbox.
    try {
      // The same question already filed from a timed-out Ask Alex chat: that row, not a second one.
      const already = await waitingHelpRow(email, question).catch(() => null);
      if (already) {
        if (!already.fromName && name) await storage.updateInbound(already.id, { fromName: name });
        draftLater(already.id, { ack: true });
        res.json({ ok: true, id: row.id, sent });
        return;
      }
      const inbound = await storage.createInbound({
        resendId: "", messageId: "", fromEmail: email, fromName: name, toAddr: "Help chat",
        subject: `Your question: ${question.replace(/\s+/g, " ").slice(0, 70)}${question.length > 70 ? "…" : ""}`,
        bodyText: `${question}\n\n(From the Help chat${page ? ` on ${page}` : ""}.)\n\nThe chat so far:\n${transcript}`,
        receivedAt: new Date().toISOString(), broadcastId: null, category: "", summary: "",
        draftFrom: "team", draftSubject: "", draftText: "", status: "new",
        repliedAt: null, replyResendId: "", replyFrom: "", replyText: "", ackAt: null, ackResendId: "", ackText: "",
      });
      draftLater(inbound.id, { ack: true });
    } catch (err) {
      console.error("Help handoff filing failed:", err);
    }
    res.json({ ok: true, id: row.id, sent });
  });

  app.get("/api/admin/help-requests", requireAdmin, async (_req, res) => {
    res.json(await storage.listHelpRequests());
  });

  // Whether the public forms should show the Cloudflare check, and with which
  // key. Served rather than baked into the bundle so the two keys live in one
  // place and a stale client can never disagree with the server.
  app.get("/api/turnstile", (_req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.json({ siteKey: turnstileSiteKey() });
  });

  app.post("/api/host/request-code", async (req, res) => {
    const email = String(req.body?.email || "").trim().toLowerCase();
    if (!email || !email.includes("@")) {
      res.status(400).json({ message: "Enter a valid email" });
      return;
    }
    if (!(await requireHuman(req, res))) return;
    const code = crypto.randomInt(100000, 1000000).toString();
    const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();
    await storage.supersedeLoginTokens(email);
    await storage.createLoginToken(email, code, expiresAt);
    if (!process.env.RESEND_API_KEY && process.env.NODE_ENV !== "production") {
      // Local dev without Resend: surface the code in the terminal so sign-in still works.
      console.log(`[dev] login code for ${email}: ${code}`);
    }
    await sendLoginCodeEmail({ to: email, code, context: req.body?.context === "dx" ? "dx" : req.body?.context === "bf" ? "bf" : undefined });
    res.json({ ok: true, message: "We sent a 6-digit code to that email." });
  });

  // ---- Host: verify a typed sign-in code, start session -----------------------
  app.post("/api/host/verify-code", async (req, res) => {
    const email = String(req.body?.email || "").trim().toLowerCase();
    const code = String(req.body?.code || "").trim();
    if (!email || !code) {
      res.status(400).json({ message: "Enter your email and the code" });
      return;
    }
    const row = await storage.getLoginToken(email, code);
    if (!row) {
      res.status(401).json({ message: "We don't recognise that code. Check the newest email — an older code stops working once you ask for another." });
      return;
    }
    if (row.usedAt) {
      res.status(401).json({ message: "That code has already been used. Ask for a new one." });
      return;
    }
    if (new Date(row.expiresAt).getTime() < Date.now()) {
      res.status(401).json({ message: "That code has expired — they last 15 minutes. Ask for a new one." });
      return;
    }
    await storage.markLoginTokenUsed(row.id);
    setSessionCookie(res, email, req.body?.remember === true);
    res.json({ ok: true, email });
  });

  // ---- Host: sign out ----------------------------------------------------------
  app.post("/api/host/logout", (_req, res) => {
    clearSessionCookie(res);
    res.json({ ok: true });
  });

  // ---- Host: how long this sign-in lasts ------------------------------------
  app.get("/api/host/session", (req, res) => {
    noStore(res);
    const sess = getSession(req);
    if (!sess) {
      res.status(401).json({ message: "Please sign in again." });
      return;
    }
    res.json({ email: sess.email, expiresAt: new Date(sess.exp).toISOString(), remember: sess.remember, signedInAt: sess.iat ? new Date(sess.iat).toISOString() : null });
  });

  // ---- Host: fetch their podcaster profile (null if not set up yet) --------
  app.get("/api/host/profile", requireHostSession, async (req, res) => {
    const email = (req as any).hostEmail as string;
    const profile = await storage.getProfileByEmail(email);
    // The AI-accounts answer reads as a list, and null when never asked; aiAsk = a new account that hasn't answered.
    res.json(profile ? { ...profile, aiTools: aiToolsOf(profile.aiTools), aiToolsAt: profile.aiToolsAt || null, aiAsk: shouldAskAiTools(profile) } : null);
  });

  // ---- Host: which AI accounts they have (Andrew, 29 Nov: asked in the new-account flow) ----
  // JSON { aiTools: ["claude", "chatgpt"] } or ["none"]. Stamps when they answered; changes nothing else.
  app.patch("/api/host/profile", requireHostSession, async (req, res) => {
    const email = (req as any).hostEmail as string;
    if (!("aiTools" in (req.body ?? {}))) return res.status(400).json({ message: "Nothing to save." });
    const r = checkAiTools(req.body.aiTools);
    if ("message" in r) return res.status(400).json({ message: r.message });
    if (!(await storage.getProfileByEmail(email))) return res.status(404).json({ message: "Set up your profile first." });
    const p = await storage.upsertProfile(email, { aiTools: r.tools.join(","), aiToolsAt: new Date().toISOString() } as never);
    res.json({ aiTools: aiToolsOf(p.aiTools), aiToolsAt: p.aiToolsAt || null });
  });

  // ---- Host: their own on/off for the public Member Directory (Andrew, 27 Nov 2026) ----
  app.put("/api/host/directory-listing", requireHostSession, async (req, res) => {
    const email = (req as any).hostEmail as string;
    if (typeof req.body?.listed !== "boolean") return res.status(400).json({ message: "On or off?" });
    if (!(await storage.getProfileByEmail(email))) return res.status(404).json({ message: "Set up your profile first." });
    const p = await storage.upsertProfile(email, { directoryHidden: !req.body.listed } as never);
    res.json({ listed: !p.directoryHidden });
  });

  // ---- Host: create/update their podcaster profile (multipart: fields + optional photo) --
  app.put("/api/host/profile", requireHostSession, (req, res, next) => {
    upload.single("photo")(req, res, (err) => {
      if (err) {
        res.status(400).json({ message: err.message || "Couldn't process that photo." });
        return;
      }
      next();
    });
  }, async (req, res) => {
    const email = (req as any).hostEmail as string;
    const body = req.body as Record<string, string>;
    const raw = {
      podcastName: body.podcastName ?? "",
      hostName: body.hostName ?? "",
      interests: String(body.interests ?? "").split(",").map((v) => v.trim()).filter((v) => (INTERESTS as readonly string[]).includes(v)).join(","),
      phone: body.phone ?? "",
      numPeople: Number(body.numPeople) || 1,
      hasVideoIntro: body.hasVideoIntro === "true",
      hasVideoOutro: body.hasVideoOutro === "true",
      hasSlides: body.hasSlides === "true",
      hasImages: body.hasImages === "true",
      needsInterviewer: body.needsInterviewer === "true",
      // Both of these were added to the schema without being read here, so
      // every save 400'd on a missing required field — silently, because the
      // callers didn't surface the error. A checklist item that would not
      // cross off was the visible half of it.
      shareAudienceStats: body.shareAudienceStats === "true",
      mediaAnswered: body.mediaAnswered === "true",
      detailsAnswered: body.detailsAnswered === "true",
      socialLinks: body.socialLinks ?? "",
      rssUrl: body.rssUrl ?? "",
      youtubeUrl: body.youtubeUrl ?? "",
      showFormat: body.showFormat === "prerecorded" ? "prerecorded" : "live",
      recordingUrl: body.recordingUrl ?? "",
      introStyle: body.introStyle === "straight" ? "straight" : "virtual",
      branch: body.branch ?? "",
      serviceStatus: body.serviceStatus ?? "",
      recordingMode: body.recordingMode ?? "",
      postEdits: body.postEdits ?? "",
      streamPlatform: body.streamPlatform ?? "",
      streamPlatformOther: body.streamPlatformOther ?? "",
      guests: body.guests ?? "",
      interviewQuestions: body.interviewQuestions ?? "",
      promoNotes: body.promoNotes ?? "",
      notes: body.notes ?? "",
    };

    // A field the caller didn't send keeps what's saved. Several screens save
    // part of the profile (the consent switch, show materials); without this
    // they wiped interests — turning a non-podcaster back into a podcaster
    // who then couldn't save (6 Oct onboarding audit) — and the show notes.
    const existing = await storage.getProfileByEmail(email);
    if (existing) {
      const keep = raw as Record<string, unknown>;
      for (const k of Object.keys(keep)) {
        if (!(k in body) && (existing as Record<string, unknown>)[k] !== undefined && (existing as Record<string, unknown>)[k] !== null) keep[k] = (existing as Record<string, unknown>)[k];
      }
    }

    const parsed = insertProfileSchema.safeParse(raw);
    if (!parsed.success) {
      res.status(400).json({ message: fromError(parsed.error).toString() });
      return;
    }

    let photoUrl: string | undefined;
    let photoOriginalUrl: string | undefined;
    if (req.file) {
      try {
        const saved = await enhanceAndSavePhoto(req.file.buffer);
        photoUrl = saved.url;
        photoOriginalUrl = saved.originalUrl;
      } catch (err) {
        res.status(400).json({ message: "That photo couldn't be processed — try a different file." });
        return;
      }
    }
    // No photo is fine at sign-up: it's a checklist item after, not a wall
    // before the dashboard. (The directory leaves out cards with no photo.)

    const updated = await storage.upsertProfile(email, {
      ...parsed.data,
      ...(photoUrl ? { photoUrl } : {}),
      ...(photoOriginalUrl ? { photoOriginalUrl } : {}),
    });
    // Keep any slots they already hold in step with the profile.
    await storage.syncSignupsFromProfile(email, updated);
    res.json(updated);
  });

  // ---- The headshot link -------------------------------------------------------
  //      A page a podcaster can reach from an email without signing in, whose
  //      only job is to take one good photograph of them.
  //
  //      Sign-in is the reason these requests fail. Asking thirty busy people
  //      to remember which address they used, wait for a code, find the right
  //      screen and then upload is four chances to give up before the thing we
  //      actually need. The link is the screen.
  //
  //      It carries no session and grants nothing: the token names one email
  //      and the only thing it can do is replace that person's photo. Rotating
  //      SESSION_SECRET invalidates every one of them at once.

  /** A 25MB cap rather than 10: a print headshot off a real camera is bigger. */
  const headshotUpload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 25 * 1024 * 1024 },
    fileFilter: (_req, file, cb) => {
      if (!file.mimetype.startsWith("image/")) {
        cb(new Error("Please upload an image file."));
        return;
      }
      cb(null, true);
    },
  });

  /**
   * The links themselves, minted by the server that validates them.
   *
   * A script cannot make these. It would have to hold SESSION_SECRET, and the
   * one on a laptop is not the one on Vercel — so every link it produced
   * looked right, and every one of them was dead on arrival.
   */
  app.get("/api/admin/headshot-links", requireAdmin, async (_req, res) => {
    noStore(res);
    const signups = (await storage.listSignups(1)).filter((x) => x.status !== "cancelled");
    const seen = new Set<string>();
    const out: { email: string; hostName: string; podcastName: string; token: string; printable: boolean }[] = [];
    for (const s of signups) {
      const email = s.email.trim().toLowerCase();
      if (!email || seen.has(email)) continue;
      seen.add(email);
      const profile = await storage.getProfileByEmail(email);
      out.push({
        email,
        hostName: profile?.hostName || s.hostName || "",
        podcastName: s.podcastName || "",
        token: headshotToken(email),
        printable: Boolean(profile?.photoOriginalUrl),
      });
    }
    res.json(out);
  });

  /**
   * Does Adobe answer us?
   *
   * Checked on the server because that is where the secret is. The alternative
   * is pulling it onto a laptop to try it, which defeats the point of it being
   * a secret at all — and Vercel deliberately will not let you.
   *
   * PDF Services takes the client id and secret straight to its own /token,
   * with no scopes, and hands back a bearer token. Nothing here creates a job
   * or spends a transaction from the free tier's 500.
   */
  /**
   * Which automatic nudges are held, and how many people are waiting.
   *
   * A nudge row with emailed = false is claimed and will never send. Without
   * this the cadence screen shows "Scheduled" against something that cannot
   * fire — which is exactly the state the prep nudge is in right now, and the
   * screen had no way to say so.
   */
  app.get("/api/admin/nudges/held", requireAdmin, async (_req, res) => {
    noStore(res);
    const featured = await storage.getFeaturedEvent();
    const active = (await storage.listSignups(featured.id)).filter((x) => x.status !== "cancelled");
    const all = await storage.listNudgesForSignups(active.map((x) => x.id));
    const held: Record<string, number> = {};
    const sent: Record<string, number> = {};
    for (const n of all) {
      const bucket = n.emailed ? sent : held;
      bucket[n.kind] = (bucket[n.kind] ?? 0) + 1;
    }
    res.json({ held, sent, total: active.length });
  });

  app.get("/api/admin/adobe/check", requireAdmin, async (_req, res) => {
    noStore(res);
    const id = process.env.ADOBE_CLIENT_ID ?? "";
    const secret = process.env.ADOBE_CLIENT_SECRET ?? "";
    if (!id || !secret) {
      res.json({ ok: false, reason: `missing ${!id ? "ADOBE_CLIENT_ID" : ""}${!id && !secret ? " and " : ""}${!secret ? "ADOBE_CLIENT_SECRET" : ""}` });
      return;
    }
    try {
      const r = await fetch("https://pdf-services.adobe.io/token", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ client_id: id, client_secret: secret }),
      });
      const text = await r.text();
      if (!r.ok) {
        // The shape of what we hold, never the value. "invalid client_id" has
        // two very different causes — a credential Adobe does not recognise,
        // and a value that arrived here mangled — and the length tells them
        // apart without anyone pasting a secret anywhere to find out.
        res.json({
          ok: false,
          status: r.status,
          reason: text.slice(0, 300),
          idLength: id.length,
          idTail: id.slice(-4),
          idLooksHex: /^[0-9a-f]+$/i.test(id),
          secretLength: secret.length,
          secretPrefix: secret.slice(0, 4),
        });
        return;
      }
      const body = JSON.parse(text) as { access_token?: string; expires_in?: number };
      res.json({
        ok: Boolean(body.access_token),
        expiresInMinutes: body.expires_in ? Math.round(body.expires_in / 60) : null,
        // Never the token itself — only that one arrived and how long it lasts.
        idTail: id.slice(-4),
      });
    } catch (err) {
      res.json({ ok: false, reason: (err as Error).message });
    }
  });

  /** Who the link is for, so the page can greet them by name. */
  app.get("/api/headshot/:token", async (req, res) => {
    noStore(res);
    const email = emailFromToken(req.params.token);
    if (!email) {
      res.status(404).json({ message: "That link isn't valid. Ask us for a new one." });
      return;
    }
    const profile = await storage.getProfileByEmail(email);
    const [signup] = (await storage.listSignups(1)).filter(
      (x) => x.status !== "cancelled" && x.email.trim().toLowerCase() === email,
    );
    res.json({
      hostName: profile?.hostName ?? signup?.hostName ?? "",
      podcastName: signup?.podcastName ?? profile?.podcastName ?? "",
      currentPhotoUrl: profile?.photoUrl ?? signup?.photoUrl ?? "",
      // Whether what we hold could already be printed, so somebody who has
      // already done this is told so rather than asked twice.
      alreadyPrintable: Boolean(profile?.photoOriginalUrl),
    });
  });

  /** An admin puts in a podcaster's photo for them (the magazine's Change photo): web and print copies, as the headshot page does. */
  app.post("/api/admin/signups/:id/photo", requireAdmin, headshotUpload.single("photo"), async (req, res) => {
    const signup = await storage.getSignupById(Number(req.params.id));
    if (!signup) return res.status(404).json({ message: "No such show." });
    if (!req.file) return res.status(400).json({ message: "Pick a photo first." });
    try {
      const saved = await enhanceAndSavePhoto(req.file.buffer);
      const updated = await storage.upsertProfile(signup.email, { photoUrl: saved.url, ...(saved.originalUrl ? { photoOriginalUrl: saved.originalUrl } : {}) } as never);
      await storage.syncSignupsFromProfile(signup.email, updated);
      const meta = await sharp(req.file.buffer).metadata().catch(() => ({} as { width?: number; height?: number }));
      res.json({ ok: true, photoUrl: saved.url, width: meta.width ?? 0, height: meta.height ?? 0 });
    } catch (err) {
      console.error("Admin photo upload failed:", err);
      res.status(400).json({ message: "That photo couldn't be processed. Try a different file." });
    }
  });

  /**
   * Ask one podcaster for a photo of themselves (the magazine's Ask for a photo): their own
   * no-sign-in upload link, sent from hello@ when an admin presses the button.
   */
  app.post("/api/admin/signups/:id/ask-photo", requireAdmin, async (req, res) => {
    const signup = await storage.getSignupById(Number(req.params.id));
    if (!signup) return res.status(404).json({ message: "No such show." });
    const origin = SITE_ORIGIN;
    const link = `${origin}/headshot/${headshotToken(signup.email)}`;
    const escapeHtml = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
    const first = (signup.hostName || "").replace(/^(dr|mr|mrs|ms|sgt|sergeant major|sgtmaj)\.?\s+(\(ret\.\)\s+)?/i, "").trim().split(/\s+/)[0] || "there";
    const show = signup.podcastName.trim();
    const text = `Hi ${first},

We're putting together the keepsake magazine for Monday's Podcast Marathon, and ${show} gets a full page. It opens with a big photo of you, and right now all we have is your show's artwork or a small photo that blurs when it's printed.

Could you send us a photo of yourself? Upload it here, no sign-in needed:
${link}

The biggest file you have is best, straight off the camera or phone. A photo of you, not the show logo, and don't crop it.

If you can send it by Friday, you'll be in the magazine on Monday.

Thank you,
The Podcast Marathon team`;
    const html = emailShell({
      banner: EMAIL_BANNERS.podcasters,
      eyebrow: "The Podcast Marathon · keepsake magazine",
      heading: "A photo of you, for your page",
      body: `<p>Hi ${escapeHtml(first)},</p>
<p>We're putting together the keepsake magazine for Monday's Podcast Marathon, and <strong>${escapeHtml(show)}</strong> gets a full page. It opens with a big photo of you, and right now all we have is your show's artwork or a small photo that blurs when it's printed.</p>
<p>Could you send us a photo of yourself? The button opens your own upload page, no sign-in needed.</p>
<ul><li>The biggest file you have, straight off the camera or phone.</li><li>A photo of you, not the show logo.</li><li>Don't crop it. We'll do that.</li></ul>
<p>If you can send it by Friday, you'll be in the magazine on Monday.</p>
<p>Thank you,<br/>The Podcast Marathon team</p>`,
      cta: { href: link, label: "Send us your photo" },
    });
    const id = await sendOneOffEmail({ kind: "photo-request", to: signup.email, subject: "A photo of you, for your page in the magazine", html, text });
    if (!id) return res.status(502).json({ message: "The email didn't go. Try again in a minute." });
    res.json({ ok: true, to: signup.email });
  });

  app.post("/api/headshot/:token", headshotUpload.single("photo"), async (req, res) => {
    const email = emailFromToken(String(req.params.token ?? ""));
    if (!email) {
      res.status(404).json({ message: "That link isn't valid. Ask us for a new one." });
      return;
    }
    if (!req.file) {
      res.status(400).json({ message: "Pick a photo first." });
      return;
    }
    try {
      const saved = await enhanceAndSavePhoto(req.file.buffer);
      if (!saved.originalUrl) {
        // The print copy is the entire point of this page. Losing it quietly
        // here would mean somebody does the work and we still cannot print.
        res.status(500).json({ message: "We couldn't keep a print copy of that. Try again, or send it to us directly." });
        return;
      }
      const updated = await storage.upsertProfile(email, {
        photoUrl: saved.url,
        photoOriginalUrl: saved.originalUrl,
      } as never);
      await storage.syncSignupsFromProfile(email, updated);
      res.json({ ok: true, photoUrl: saved.url });
    } catch (err) {
      console.error("Headshot upload failed:", err);
      res.status(400).json({ message: "That photo couldn't be processed — try a different file." });
    }
  });

  // ---- Host: per-event shows ---------------------------------------------------
  //      A show belongs to an event, not to the person. These read and write
  //      that record; the profile stays about them.

  /** Every event, with what this podcaster has done on each. */
  // ---- Host: Pro interest -----------------------------------------------------

  /**
   * "I'd use this" on the Pro page. The same interest list the public
   * platform form feeds, so one place holds who wants what; a second press
   * for the same feature is a no-op rather than a second email to us.
   */
  app.post("/api/host/pro-interest", requireHostSession, async (req, res) => {
    const email = ((req as any).hostEmail as string).toLowerCase().trim();
    const feature = String(req.body?.feature ?? "").trim();
    if (!["campaigns", "crm", "studio", "postify", "tokens-10", "tokens-25", "tokens-60"].includes(feature)) return res.status(400).json({ message: "Which feature?" });
    const profile = await storage.getProfileByEmail(email);
    const notes = `Pro interest: ${feature}`;
    const already = (await storage.listPlatformInterest()).some((r) => r.email.toLowerCase() === email && r.notes === notes);
    if (already) return res.json({ ok: true, already: true });
    const v = {
      intent: "beta",
      name: profile?.hostName || email,
      email,
      organization: profile?.podcastName || "",
      eventTiming: "",
      notes,
    };
    await storage.createPlatformInterest(v);
    try {
      await sendPlatformInterestEmail(v as any);
    } catch (err) {
      console.error("Pro interest notification failed:", err);
    }
    res.json({ ok: true });
  });

  // ---- Host: Alex, by text: server/greenRoomChat.ts --------------------------

  // ---- Host: co-hosting -------------------------------------------------------

  /**
   * The broadcast day in hours, and who has each one.
   *
   * Names are shown to other podcasters — first name and show — because
   * "taken" on its own invites the question "by whom", and the answer is
   * public the moment they are on air together.
   */
  async function cohostBoard(eventId: number, viewerEmail: string) {
    const event = await storage.getEventById(eventId);
    if (!event) return null;
    const claims = await storage.listCohostSlots(eventId);
    const active = (await storage.listSignups(eventId)).filter((s) => s.status !== "cancelled");
    const byEmail = new Map(active.map((s) => [s.email.trim().toLowerCase(), { hostName: s.hostName, podcastName: s.podcastName }]));
    // A co-host placed by the organisers may be registered without a slot —
    // the lineup was full — so their name comes from the profile instead.
    for (const c of claims) {
      if (byEmail.has(c.email)) continue;
      const prof = await storage.getProfileByEmail(c.email);
      if (prof) byEmail.set(c.email, { hostName: prof.hostName, podcastName: prof.podcastName.trim() });
    }
    const me = viewerEmail.trim().toLowerCase();
    const start = Date.parse(event.startAtUtc);
    const blockMs = COHOST_BLOCK_MINUTES * 60_000;
    const blocks = Math.max(1, Math.round((event.durationHours * 60) / COHOST_BLOCK_MINUTES));
    // Which hours the viewer's own show falls in — they cannot co-host those.
    const mySlots = active.filter((s) => s.email.trim().toLowerCase() === me).map((s) => s.slotIndex);
    const yourShowBlocks = new Set(mySlots.map((i) => Math.floor((i * event.slotMinutes) / COHOST_BLOCK_MINUTES)));
    return {
      blockMinutes: COHOST_BLOCK_MINUTES,
      blocks: Array.from({ length: blocks }, (_, i) => {
        const claim = claims.find((c) => c.blockIndex === i);
        const who = claim ? byEmail.get(claim.email) : undefined;
        return {
          index: i,
          startAtUtc: new Date(start + i * blockMs).toISOString(),
          endAtUtc: new Date(start + (i + 1) * blockMs).toISOString(),
          mine: !!claim && claim.email === me,
          yourShow: yourShowBlocks.has(i),
          takenBy: claim && !(claim.email === me)
            ? { firstName: (who?.hostName ?? "").trim().split(/\s+/)[0] || "Someone", podcastName: who?.podcastName ?? "" }
            : null,
        };
      }),
    };
  }

  /**
   * The co-host's own view of the day: the hours they hold at the desk and
   * every show inside them, with the line to say and the sponsor to thank,
   * plus any segment they share with Riccoh. A podcaster who also co-hosts
   * gets this beside their show; a co-host with no show gets it instead.
   */
  /** "I've read my script and the run of show" — what lets a host or co-host put themselves on air. */
  app.post("/api/host/ready", requireHostSession, async (req, res) => {
    const email = ((req as any).hostEmail as string).trim().toLowerCase();
    const eventId = Number(req.body?.eventId) || (await storage.getFeaturedEvent()).id;
    const at = new Date().toISOString();
    await storage.setSetting(readyKey(eventId, email), at);
    res.json({ readyAt: at });
  });

  app.get("/api/host/cohost", requireHostSession, async (req, res) => {
    noStore(res);
    const email = ((req as any).hostEmail as string).trim().toLowerCase();
    const featured = await storage.getFeaturedEvent();
    const ev = (Number(req.query.eventId) ? await storage.getEventById(Number(req.query.eventId)) : null) ?? featured;
    const claims = (await storage.listCohostSlots(ev.id)).filter((c) => c.email.trim().toLowerCase() === email).sort((a, b) => a.blockIndex - b.blockIndex);
    const active = (await storage.listSignups(ev.id)).filter((s) => s.status !== "cancelled");
    const shared = active.filter((s) => (s.coHostEmail ?? "").trim().toLowerCase() === email);
    if (claims.length === 0 && shared.length === 0) return res.json({ isCohost: false, studioHost: (await studioHostEmails(ev.id)).includes(email) });
    const runItems = await storage.listRunOfShow(ev.id);
    const lines = await storage.listCohostLines(ev.id);
    const sponsors = await sponsorsBySignup(ev.id);
    const start = Date.parse(ev.startAtUtc);
    const blockMs = COHOST_BLOCK_MINUTES * 60_000;
    const slotMs = ev.slotMinutes * 60_000;
    const showOf = async (sg: SignupRow) => {
      const blockStart = new Date(start + sg.slotIndex * slotMs);
      const onAir = ev.bufferPosition === "before"
        ? { start: new Date(blockStart.getTime() + ev.bufferMinutes * 60_000), end: new Date(blockStart.getTime() + (ev.bufferMinutes + ev.onAirMinutes) * 60_000) }
        : { start: blockStart, end: new Date(blockStart.getTime() + ev.onAirMinutes * 60_000) };
      const intro = runItems.find((r) => r.signupId === sg.id && r.kind === "Intro");
      const segment = runItems.find((r) => r.signupId === sg.id && r.kind === "Segment");
      const line = intro ? lines.find((l) => l.runItemId === intro.id) : undefined;
      const sp = sponsors.get(sg.id);
      const recordingSeconds = segment?.mediaUrl ? await mediaSecondsFor(segment.mediaUrl) : 0;
      return {
        signupId: sg.id, slotIndex: sg.slotIndex, podcastName: sg.podcastName, hostName: sg.hostName, photoUrl: sg.photoUrl,
        showFormat: sg.showFormat, onAirStartUtc: onAir.start.toISOString(), onAirEndUtc: onAir.end.toISOString(),
        recordingSeconds, recordingLabel: segment?.mediaLabel ?? "", onAirMinutes: ev.onAirMinutes,
        line: line?.host || line?.short || line?.standard || "",
        sponsor: sp ? { name: sp.name, readLine: sp.readLine } : null,
      };
    };
    const hours = await Promise.all(claims.map(async (c) => {
      const s0 = start + c.blockIndex * blockMs; const e0 = s0 + blockMs;
      const shows = await Promise.all(active.filter((sg) => { const t = start + sg.slotIndex * slotMs; return t >= s0 && t < e0; }).sort((a, b) => a.slotIndex - b.slotIndex).map(showOf));
      return { blockIndex: c.blockIndex, startAtUtc: new Date(s0).toISOString(), endAtUtc: new Date(e0).toISOString(), shows };
    }));
    // Every hand-off this person holds, in order, with its script: the desk
    // goes to the co-host of the next show's hour, else whoever holds this
    // one (the same rule the studio uses), and none after the last show.
    const allClaims = await storage.listCohostSlots(ev.id);
    const holder = (iso: string) => allClaims.find((c) => c.blockIndex === Math.floor((Date.parse(iso) - start) / blockMs))?.email.trim().toLowerCase() ?? "";
    const scripts = new Map(lines.filter((l) => l.kind === "handoff").map((l) => [l.runItemId, l.host]));
    const byId = new Map(active.map((sg) => [sg.id, sg]));
    const handoffs = [];
    for (let i = 0; i < runItems.length; i++) {
      const row = runItems[i];
      if (row.kind !== "Handoff") continue;
      const next = runItems.slice(i + 1).find((r) => r.kind === "Segment");
      if (!next) continue;
      if ((holder(next.startAtUtc) || holder(row.startAtUtc)) !== email) continue;
      const prev = runItems.slice(0, i).reverse().find((r) => r.kind === "Segment");
      const prevSg = prev?.signupId ? byId.get(prev.signupId) : undefined;
      const nextSg = next.signupId ? byId.get(next.signupId) : undefined;
      handoffs.push({
        runItemId: row.id,
        atUtc: row.startAtUtc,
        thanks: prevSg ? { hostName: prevSg.hostName, podcastName: prevSg.podcastName, photoUrl: prevSg.photoUrl } : null,
        next: nextSg ? await showOf(nextSg) : null,
        script: scripts.get(row.id) ?? "",
      });
    }
    const studio = (await storage.listStudios(ev.id))[0];
    const profile = await storage.getProfileByEmail(email);
    res.json({
      isCohost: true,
      readyAt: (await storage.getSetting(readyKey(ev.id, email))) || "",
      handoffs,
      studioHost: (await studioHostEmails(ev.id)).includes(email),
      name: profile?.hostName ?? "",
      event: { id: ev.id, name: ev.name, startAtUtc: ev.startAtUtc, slotMinutes: ev.slotMinutes, durationHours: ev.durationHours, slug: ev.slug },
      hours,
      shared: await Promise.all(shared.map(showOf)),
      studioId: studio?.id ?? null,
    });
  });

  /** Admin: the desk host's script for each hand-off, by the row's source key (handoff-7). */
  app.put("/api/admin/handoff-scripts", requireAdmin, async (req, res) => {
    if ((req as any).studioHost) return res.status(403).json({ message: "Admins only." });
    const eventId = Number(req.body?.eventId) || (await storage.getFeaturedEvent()).id;
    const given = (req.body?.scripts ?? {}) as Record<string, unknown>;
    const rows = await storage.listRunOfShow(eventId);
    const saved: string[] = [];
    for (const [key, text] of Object.entries(given)) {
      const row = rows.find((r) => r.sourceKey === key && r.kind === "Handoff");
      if (!row) continue;
      await storage.saveHandoffScript(eventId, row.id, String(text ?? "").slice(0, 6000));
      saved.push(key);
    }
    res.json({ saved });
  });

  app.get("/api/host/cohost-slots/:eventId", requireHostSession, async (req, res) => {
    const board = await cohostBoard(Number(req.params.eventId), (req as any).hostEmail as string);
    if (!board) return res.status(404).json({ message: "No such event." });
    noStore(res);
    res.json(board);
  });

  app.post("/api/host/cohost-slots/:eventId", requireHostSession, async (req, res) => {
    const eventId = Number(req.params.eventId);
    const email = (req as any).hostEmail as string;
    const blockIndex = Number(req.body?.blockIndex);
    const board = await cohostBoard(eventId, email);
    if (!board) return res.status(404).json({ message: "No such event." });
    const block = board.blocks[blockIndex];
    if (!block) return res.status(400).json({ message: "That hour is not on the schedule." });
    if (block.yourShow) return res.status(400).json({ message: "Your own show is on in that hour." });
    if (block.takenBy) return res.status(409).json({ message: `${block.takenBy.firstName} already has that hour.` });
    const row = await storage.claimCohostSlot(eventId, blockIndex, email);
    if (!row) return res.status(409).json({ message: "Somebody took that hour a moment ago." });
    res.json(await cohostBoard(eventId, email));
  });

  app.delete("/api/host/cohost-slots/:eventId/:blockIndex", requireHostSession, async (req, res) => {
    const eventId = Number(req.params.eventId);
    const email = (req as any).hostEmail as string;
    await storage.releaseCohostSlot(eventId, Number(req.params.blockIndex), email);
    res.json(await cohostBoard(eventId, email));
  });

  /**
   * Set a podcaster's recording or format on their behalf.
   *
   * Replies come to the inbox as links — "the link to the show is …" — and
   * until now the only way to file one was for the podcaster to log in and
   * paste it themselves, or for somebody to write SQL. Only the two fields a
   * reply ever carries.
   */
  app.patch("/api/admin/shows/:eventId/:email", requireAdmin, async (req, res) => {
    const eventId = Number(req.params.eventId);
    const email = decodeURIComponent(String(req.params.email)).trim().toLowerCase();
    const body = req.body as { recordingUrl?: string; showFormat?: string };
    const patch: { recordingUrl?: string; showFormat?: string } = {};
    if (typeof body.recordingUrl === "string") {
      const url = body.recordingUrl.trim();
      if (url && !/^https?:\/\//i.test(url)) return res.status(400).json({ message: "The recording needs to be a link." });
      patch.recordingUrl = url;
    }
    if (body.showFormat === "live" || body.showFormat === "prerecorded") patch.showFormat = body.showFormat;
    if (!Object.keys(patch).length) return res.status(400).json({ message: "Nothing to change." });
    const active = (await storage.listSignups(eventId)).some((s) => s.status !== "cancelled" && s.email.trim().toLowerCase() === email);
    if (!active) return res.status(404).json({ message: "No booking for that address on this event." });
    const show = await storage.upsertEventShow(email, eventId, patch);
    // The booking's own copy too, or the agenda badge and the run of show
    // keep the old answer.
    await storage.updateSignupFormatByEmail(eventId, email, patch);
    res.json(show);
  });

  /**
   * Place a co-host in an hour, or take one out.
   *
   * Some co-hosts are arranged by the organisers rather than self-served —
   * a registered podcaster with no slot, paired with Riccoh for the opening.
   * Same table, same one-per-hour rule; only the hand on the button differs.
   */
  app.post("/api/admin/cohost-slots", requireAdmin, async (req, res) => {
    const eventId = Number(req.body?.eventId) || (await storage.getFeaturedEvent())?.id;
    const blockIndex = Number(req.body?.blockIndex);
    const email = String(req.body?.email ?? "").trim().toLowerCase();
    if (!eventId || !Number.isInteger(blockIndex) || blockIndex < 0 || !email.includes("@")) {
      return res.status(400).json({ message: "Need an event, an hour and an address." });
    }
    const row = await storage.claimCohostSlot(eventId, blockIndex, email);
    if (!row) return res.status(409).json({ message: "Somebody already has that hour." });
    showHostsCache = null;
    res.json(row);
  });
  app.delete("/api/admin/cohost-slots/:eventId/:blockIndex", requireAdmin, async (req, res) => {
    const email = String(req.query.email ?? "").trim().toLowerCase();
    const ok = await storage.releaseCohostSlot(Number(req.params.eventId), Number(req.params.blockIndex), email);
    showHostsCache = null;
    res.json({ ok });
  });

  /** Who has signed up to co-host, hour by hour, for the run of show. */
  app.get("/api/admin/cohost-slots", requireAdmin, async (req, res) => {
    const eventId = Number(req.query.eventId) || (await storage.getFeaturedEvent())?.id;
    if (!eventId) return res.json([]);
    const event = await storage.getEventById(eventId);
    const claims = await storage.listCohostSlots(eventId);
    const active = (await storage.listSignups(eventId)).filter((s) => s.status !== "cancelled");
    const byEmail = new Map(active.map((s) => [s.email.trim().toLowerCase(), { hostName: s.hostName, podcastName: s.podcastName }]));
    for (const c of claims) {
      if (byEmail.has(c.email)) continue;
      const prof = await storage.getProfileByEmail(c.email);
      if (prof) byEmail.set(c.email, { hostName: prof.hostName, podcastName: prof.podcastName.trim() });
    }
    noStore(res);
    res.json(claims.map((c) => {
      const s = byEmail.get(c.email);
      return {
        blockIndex: c.blockIndex,
        startAtUtc: event ? new Date(Date.parse(event.startAtUtc) + c.blockIndex * COHOST_BLOCK_MINUTES * 60_000).toISOString() : "",
        email: c.email,
        hostName: s?.hostName ?? "",
        podcastName: s?.podcastName ?? "",
        claimedAt: c.claimedAt,
      };
    }));
  });

  app.get("/api/host/events", requireHostSession, async (req, res) => {
    const email = (req as any).hostEmail as string;
    // Switching an event off hides it from podcasters too, not just the
    // public — a test event in somebody's dashboard is the thing the switch
    // exists to stop.
    // A member's "Just me" event has no slots for podcasters to take (24 Nov).
    const events = (await storage.listEvents()).filter((e) => e.visible && e.kind !== "me");
    const shows = await storage.listEventShows(email);
    const out = [];
    for (const event of events) {
      const show = shows.find((s) => s.eventId === event.id) ?? null;
      const signups = (await storage.listSignups(event.id)).filter(
        (s) => s.status !== "cancelled" && s.email.trim().toLowerCase() === email,
      );
      // An event that's over stays only for the people who were in it: a newcomer's
      // dashboard isn't hung on last month's Marathon (Andrew, 20 Oct).
      const over = Date.parse(event.startAtUtc) + event.durationHours * 3600_000 < Date.now();
      if (over && !show && signups.length === 0) continue;
      out.push({
        event: toPublicEvent(event),
        show,
        slotIndex: signups[0]?.slotIndex ?? null,
        signupId: signups[0]?.id ?? null,
      });
    }
    res.json(out);
  });

  app.get("/api/host/shows/:eventId", requireHostSession, async (req, res) => {
    const email = (req as any).hostEmail as string;
    const eventId = Number(req.params.eventId);
    const event = await storage.getEventById(eventId);
    if (!event) {
      res.status(404).json({ message: "That event no longer exists." });
      return;
    }
    const show = await storage.getEventShow(email, eventId);
    if (show) {
      res.json(show);
      return;
    }
    // Nothing set up yet — hand back the profile's values as the starting
    // point rather than an empty form.
    const profile = await storage.getProfileByEmail(email);
    res.json({
      eventId,
      showName: profile?.podcastName ?? "",
      showFormat: profile?.showFormat || "live",
      recordingUrl: profile?.recordingUrl ?? "",
      introStyle: profile?.introStyle || "virtual",
      imageUrl: "",
      interviewNeed: "none",
      isNew: true,
    });
  });

  app.put(
    "/api/host/shows/:eventId",
    requireHostSession,
    (req, res, next) => {
      upload.single("image")(req, res, (err) => {
        if (err) {
          res.status(400).json({ message: err.message || "Couldn't process that image." });
          return;
        }
        next();
      });
    },
    async (req, res) => {
      const email = (req as any).hostEmail as string;
      const eventId = Number(req.params.eventId);
      const event = await storage.getEventById(eventId);
      if (!event) {
        res.status(404).json({ message: "That event no longer exists." });
        return;
      }
      const body = req.body as Record<string, string>;
      const parsed = insertEventShowSchema.safeParse({
        showName: body.showName ?? "",
        showFormat: body.showFormat || "live",
        recordingUrl: body.recordingUrl ?? "",
        introStyle: body.introStyle || "virtual",
        interviewNeed: body.interviewNeed || "none",
      });
      if (!parsed.success) {
        res.status(400).json({ message: fromError(parsed.error).toString() });
        return;
      }

      let imageUrl: string | undefined;
      if (req.file) {
        try {
          imageUrl = (await enhanceAndSavePhoto(req.file.buffer)).url;
        } catch {
          res.status(400).json({ message: "That image couldn't be processed — try a different file." });
          return;
        }
      } else if (body.clearImage === "true") {
        imageUrl = "";
      }

      // The signup follows the show, so switching to a recorded episode here
      // would quietly turn a daytime slot into a file roll. Blocked while they
      // hold one — a slot that was already recorded keeps what it has.
      if (parsed.data.showFormat !== "live") {
        const held = (await storage.listSignups(eventId)).find(
          (sg) => sg.status !== "cancelled" && sg.email.trim().toLowerCase() === email,
        );
        if (held && held.showFormat === "live" && isLiveOnlySlot(event.startAtUtc, event.slotMinutes, held.slotIndex)) {
          const when = new Intl.DateTimeFormat("en-US", {
            timeZone: "America/New_York", hour: "numeric", minute: "2-digit", hour12: true,
          }).format(new Date(new Date(event.startAtUtc).getTime() + held.slotIndex * event.slotMinutes * 60000));
          res.status(400).json({
            message: `Your ${when} ET slot is inside the ${LIVE_ONLY_LABEL} window, which is live only. Move to an evening or overnight time first, then switch to a recorded episode.`,
          });
          return;
        }
      }

      const saved = await storage.upsertEventShow(email, eventId, {
        ...parsed.data,
        ...(imageUrl === undefined ? {} : { imageUrl }),
      });
      // A slot already claimed for this event follows the show it belongs to.
      await storage.syncSignupsFromEventShow(email, eventId, saved);
      res.json(saved);
    },
  );

  // ---- Host: social accounts via Upload-Post -----------------------------------
  //      GET    → is the feature on, and what's connected right now
  //      POST /connect → a hosted URL where they link accounts, then bounce back
  //      POST /refresh → re-read what they linked and cache it on profile + signups
  app.get("/api/host/social", requireHostSession, async (req, res) => {
    const email = (req as any).hostEmail as string;
    const profile = await storage.getProfileByEmail(email);
    // The saved copy names accounts on a profile Upload-Post no longer has: none are connected, ask them to reconnect.
    const gone = !!profile?.uploadPostUsername && isUploadPostConfigured() && !(await uploadPostProfileExists(profile.uploadPostUsername));
    res.json({
      configured: isUploadPostConfigured(),
      accounts: gone ? [] : await accountsWithoutFacebookIfOff(email, parseSocialAccounts(profile?.socialAccounts)),
      ...(gone ? { reconnect: true, message: RECONNECT_MESSAGE } : {}),
      // Facebook switched off for them (18 Dec, Riccoh): no Facebook row, and its old results show as "off".
      ...((await facebookOff(email)) ? { facebookOff: true } : {}),
      lastSyncedAt: profile?.updatedAt ?? null,
      // Free Growth accounts: social is 30 days from their first Connect. free=false means it isn't counted (a plan, comp, tester).
      trial: await socialTrial(email),
    });
  });

  function uploadPostUsernameFor(profileId: number): string {
    return `mv-${profileId}`;
  }

  app.post("/api/host/social/connect", requireHostSession, async (req, res) => {
    if (!isUploadPostConfigured()) {
      res.status(503).json({ message: "Social account linking isn't switched on yet." });
      return;
    }
    const email = (req as any).hostEmail as string;
    // Free Growth: the 30 days start here; after them, Connect is an upgrade.
    if (await socialBlocked(email, res, { start: true })) return;
    // First-time podcasters can connect socials from the setup form before
    // saving; a stub profile row (email only) gives us a stable id to key the
    // Upload-Post profile on. It stays hidden from public lists until finished.
    const profile = (await storage.getProfileByEmail(email)) ?? (await storage.upsertProfile(email, {}));
    try {
      const username = profile.uploadPostUsername || uploadPostUsernameFor(profile.id);
      await ensureUploadPostProfile(username);
      if (!profile.uploadPostUsername) {
        await storage.upsertProfile(email, { uploadPostUsername: username });
      }
      const origin = `${req.protocol}://${req.get("host")}`;
      // Back to the page they connected from (Integrations, the setup form), not always the Dashboard.
      const from = String(req.body?.returnTo ?? "");
      const back = /^\/host\/dashboard(\/[a-zA-Z-]+)?$/.test(from) ? from : "/host/dashboard/integrations";
      const url = await createConnectUrl({
        username,
        redirectUrl: `${origin}${back}?social=connected`,
        logoUrl: `${origin}/favicon.png`,
        // Facebook off for them: the page doesn't offer it, so a Meta sign-in can't bring the Page back.
        withoutFacebook: await facebookOff(email),
      });
      res.json({ url });
    } catch (err: any) {
      console.error("Upload-Post connect failed:", err);
      res.status(502).json({ message: "Couldn't start the social connection right now. Try again in a minute." });
    }
  });

  app.post("/api/host/social/refresh", requireHostSession, async (req, res) => {
    if (!isUploadPostConfigured()) {
      res.status(503).json({ message: "Social account linking isn't switched on yet." });
      return;
    }
    const email = (req as any).hostEmail as string;
    const profile = await storage.getProfileByEmail(email);
    if (!profile?.uploadPostUsername) {
      res.json({ configured: true, accounts: [] });
      return;
    }
    try {
      const accounts = await syncSocialAccounts(email, profile.uploadPostUsername);
      res.json({ configured: true, accounts });
    } catch (err: any) {
      if (isProfileGoneError(err?.status, String(err?.message ?? ""))) return void res.json({ configured: true, accounts: [], reconnect: true, message: RECONNECT_MESSAGE });
      console.error("Upload-Post refresh failed:", err);
      res.status(502).json({ message: "Couldn't read your connected accounts right now." });
    }
  });

  /** Re-read what they linked (LinkedIn as the page it posts as) and cache it on profile + signups. */
  async function syncSocialAccounts(email: string, username: string) {
    const accounts = await accountsWithoutFacebookIfOff(email, await withLinkedinPage(username, await enrichWithFollowers(username, await fetchConnectedAccounts(username))));
    const json = JSON.stringify(accounts);
    await storage.upsertProfile(email, { socialAccounts: json });
    await storage.updateSignupSocialAccountsByEmail(email, json);
    return accounts;
  }

  // LinkedIn: which page posts go out as. One login can manage several company
  // pages; the choice is Upload-Post's pin on their profile, so it holds for
  // clips, full episodes, scheduled and queued posts alike (Andrew, 23 Nov).
  app.get("/api/host/social/linkedin-pages", requireHostSession, async (req, res) => {
    const email = (req as any).hostEmail as string;
    const profile = await storage.getProfileByEmail(email);
    if (!isUploadPostConfigured() || !profile?.uploadPostUsername) return res.json({ pages: [], selectedId: null });
    try {
      const { pages, selectedId } = await linkedinPages(profile.uploadPostUsername);
      res.json({ pages: pages.map(({ id, name, picture, followers }) => ({ id, name, picture, followers })), selectedId });
    } catch (err: any) {
      console.error("Upload-Post linkedin pages failed:", err);
      res.status(502).json({ message: "Couldn't read your LinkedIn pages right now." });
    }
  });

  app.post("/api/host/social/linkedin-page", requireHostSession, async (req, res) => {
    const email = (req as any).hostEmail as string;
    const profile = await storage.getProfileByEmail(email);
    if (!isUploadPostConfigured() || !profile?.uploadPostUsername) return res.status(400).json({ message: "Connect LinkedIn first." });
    const raw = req.body?.pageId;
    const pageId = typeof raw === "string" && raw.trim() ? raw.trim() : null;
    try {
      if (pageId) {
        const { pages } = await linkedinPages(profile.uploadPostUsername);
        if (!pages.some((p) => p.id === pageId)) return res.status(400).json({ message: "That page isn't one your LinkedIn manages." });
      }
      await setLinkedinPage(profile.uploadPostUsername, pageId);
      const accounts = await syncSocialAccounts(email, profile.uploadPostUsername);
      res.json({ ok: true, accounts });
    } catch (err: any) {
      console.error("Upload-Post set linkedin page failed:", err);
      res.status(502).json({ message: "Couldn't change that on LinkedIn right now. Try again in a minute." });
    }
  });

  // ---- Host: release (cancel) one of their own slots ---------------------------
  app.delete("/api/host/signups/:id", requireHostSession, async (req, res) => {
    const email = (req as any).hostEmail as string;
    const id = Number(req.params.id);
    const row = await storage.getSignupById(id);
    if (!row || row.email.trim().toLowerCase() !== email) {
      res.status(404).json({ message: "That slot isn't yours to release." });
      return;
    }
    if (row.status === "cancelled") {
      res.json({ ok: true });
      return;
    }
    await storage.cancelSignup(id);
    // A podcaster giving up their slot is news the day it happens, not when
    // someone notices a gap in the running order. Justin's 2:30 went quietly.
    void slotReleased(row, "released it from their dashboard");
    res.json({ ok: true });
  });

  // ---- Host: dashboard data (their slot(s), fans who want a reminder, and the
  //      open schedule so they can pick and claim a new slot) ------------------
  app.get("/api/host/dashboard", requireHostSession, async (req, res) => {
    const email = (req as any).hostEmail as string;
    const event = await storage.getFeaturedEvent();
    const [signupRows, reminderRows] = await Promise.all([
      storage.listSignups(event.id),
      storage.listReminders(),
    ]);
    const active = signupRows.filter((s) => s.status !== "cancelled");
    const mySignups = active.filter((s) => s.email.trim().toLowerCase() === email);
    const mySignupIds = new Set(mySignups.map((s) => s.id));
    // Theirs: people who asked for a reminder of their show, and people who signed up on their SmartLink.
    const contacts = [
      ...reminderRows
        .filter((r) => mySignupIds.has(r.signupId))
        .map((r) => ({ id: r.id, name: r.name, email: r.email, phone: r.phone, createdAt: r.createdAt, signupId: r.signupId, source: "Show reminder" })),
      ...(await subscribersFor(email).catch(() => [])).map((x) => ({ id: 1_000_000_000 + x.id, name: x.name, email: x.email, phone: "", createdAt: x.createdAt, signupId: 0, source: "SmartLink" })),
    ];
    res.json({
      email,
      event: toPublicEvent(event),
      signups: await withCoHosts(active.map(toPublicSignup), active),
      mySignups: mySignups.map((s) => ({
        id: s.id,
        slotIndex: s.slotIndex,
        podcastName: s.podcastName,
        hostName: s.hostName,
        numPeople: s.numPeople,
        status: s.status,
        createdAt: s.createdAt,
      })),
      contacts,
    });
  });

  // ---- Admin: CRM contacts ---------------------------------------------------

  /** HMAC token for unsubscribe links — avoids a DB round-trip on click. */
  function unsubscribeToken(email: string): string {
    const secret = process.env.SESSION_SECRET || "mv-unsub-secret";
    return crypto.createHmac("sha256", secret).update(email.toLowerCase()).digest("hex").slice(0, 32);
  }

  function unsubscribeUrl(req: Request, email: string): string {
    const origin = process.env.PUBLIC_ORIGIN || `${req.protocol}://${req.get("host")}`;
    return `${origin}/api/unsubscribe?email=${encodeURIComponent(email)}&token=${unsubscribeToken(email)}`;
  }

  /**
   * "Remind me later", signed per recipient.
   *
   * Same shape as unsubscribe and for the same reason: the click has to work
   * from an email client with no session, and the signature is what stops the
   * link being edited into somebody else's address.
   */
  function followUpToken(email: string, broadcastId: number): string {
    const secret = process.env.SESSION_SECRET || "mv-unsub-secret";
    return crypto
      .createHmac("sha256", secret)
      .update(`later:${email.toLowerCase()}:${broadcastId}`)
      .digest("hex")
      .slice(0, 32);
  }

  function followUpUrl(req: Request, email: string, broadcastId: number): string {
    const origin = process.env.PUBLIC_ORIGIN || `${req.protocol}://${req.get("host")}`;
    return `${origin}/api/remind-later?email=${encodeURIComponent(email)}&b=${broadcastId}&token=${followUpToken(email, broadcastId)}`;
  }

  /** Three days, which is long enough to stop feeling like the same email. */
  const FOLLOW_UP_DAYS = 3;

  app.get("/api/remind-later", async (req, res) => {
    const { email, b, token } = req.query as { email?: string; b?: string; token?: string };
    const broadcastId = Number(b);
    if (!email || !Number.isFinite(broadcastId) || token !== followUpToken(email, broadcastId)) {
      return res.status(400).send("Invalid link.");
    }
    const due = new Date(Date.now() + FOLLOW_UP_DAYS * 86400000);
    await storage.queueFollowUp(email, broadcastId, due.toISOString());
    const when = new Intl.DateTimeFormat("en-US", {
      weekday: "long", month: "long", day: "numeric", timeZone: "America/New_York",
    }).format(due);
    // A second click lands here too and says the same thing, because the
    // honest answer to "did that work?" is the same either way.
    res.send(
      `<html><body style="font-family:system-ui,sans-serif;text-align:center;padding:64px 20px;color:#0b1220">` +
        `<h2 style="margin:0 0 10px">Got it — we'll ask again on ${when}.</h2>` +
        `<p style="color:#6b7280;margin:0">Nothing else to do. If you'd rather deal with it now, ` +
        `<a href="${SITE_ORIGIN}/host/dashboard/profile" style="color:#053877">open your profile</a>.</p>` +
        `</body></html>`,
    );
  });

  app.get("/api/admin/contacts", requireAdmin, async (_req, res) => {
    const rows = await storage.listContacts();
    res.json(rows);
  });

  app.get("/api/admin/events/:id/signup-contacts", requireAdmin, async (req, res) => {
    const eventId = Number(req.params.id);
    const rows = await storage.listSignupContactsForEvent(eventId);
    res.json(rows);
  });

  app.get("/api/admin/events/:id/signup-by-email", requireAdmin, async (req, res) => {
    const eventId = Number(req.params.id);
    const email = String(req.query.email ?? "");
    if (!email) return res.status(400).json({ error: "email required" });
    const rows = await storage.listSignups(eventId);
    const signup = rows.find((s) => s.email.toLowerCase() === email.toLowerCase());
    if (!signup) return res.status(404).json({ error: "not found" });
    res.json(signup);
  });

  app.post("/api/admin/contacts/import", requireAdmin, async (req, res) => {
    const { csv } = req.body as { csv?: string };
    if (!csv || typeof csv !== "string") return res.status(400).json({ error: "Send { csv: \"...\" }" });

    // RFC 4180-aware CSV parser: handles quoted fields (including commas and newlines inside quotes).
    function parseCsv(text: string): string[][] {
      const rows: string[][] = [];
      let row: string[] = [];
      let field = "";
      let inQuotes = false;
      for (let i = 0; i < text.length; i++) {
        const ch = text[i];
        if (inQuotes) {
          if (ch === '"') {
            if (text[i + 1] === '"') { field += '"'; i++; } // escaped quote
            else inQuotes = false;
          } else {
            field += ch;
          }
        } else if (ch === '"') {
          inQuotes = true;
        } else if (ch === ",") {
          row.push(field.trim()); field = "";
        } else if (ch === "\n" || (ch === "\r" && text[i + 1] === "\n")) {
          if (ch === "\r") i++;
          row.push(field.trim()); field = "";
          if (row.some((c) => c)) rows.push(row);
          row = [];
        } else {
          field += ch;
        }
      }
      row.push(field.trim());
      if (row.some((c) => c)) rows.push(row);
      return rows;
    }

    const rows = parseCsv(csv);
    if (rows.length < 2) return res.status(400).json({ error: "CSV must have a header row and at least one data row." });

    const header = rows[0].map((h) => h.toLowerCase());
    // Accept "email", "email address", or any header that starts with "email address"
    const emailIdx = header.findIndex((h) => h === "email" || h.startsWith("email address") || h.startsWith("email addr"));
    if (emailIdx === -1) return res.status(400).json({ error: "CSV must have an 'email' or 'email address' column." });
    const firstIdx = header.findIndex((h) => h === "first_name" || h === "firstname" || h === "first" || h === "first name");
    const lastIdx = header.findIndex((h) => h === "last_name" || h === "lastname" || h === "last" || h === "last name");

    const parsed: { email: string; firstName: string; lastName: string; source: string }[] = [];
    for (const cols of rows.slice(1)) {
      const email = (cols[emailIdx] || "").toLowerCase().trim();
      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) continue;
      parsed.push({
        email,
        firstName: firstIdx >= 0 ? (cols[firstIdx] || "").trim() : "",
        lastName: lastIdx >= 0 ? (cols[lastIdx] || "").trim() : "",
        source: "csv",
      });
    }
    if (parsed.length === 0) return res.status(400).json({ error: "No valid email addresses found in the CSV." });
    const result = await storage.upsertContacts(parsed);
    // Log this import batch
    const adminEmail = (req as any).session?.adminEmail ?? "";
    await storage.recordImport(adminEmail, result.inserted, result.updated, parsed.length).catch(() => {});
    res.json({ ...result, total: parsed.length });
  });

  app.get("/api/admin/contacts/imports", requireAdmin, async (req, res) => {
    res.json(await storage.listImports());
  });

  app.get("/api/admin/broadcasts/:id/recipients", requireAdmin, async (req, res) => {
    const broadcastId = Number(req.params.id);
    const engagementType = (req.query.engagement as string) ?? "delivered";
    const valid = ["delivered", "opened", "clicked", "bounced", "unopened"];
    if (!valid.includes(engagementType)) return res.status(400).json({ error: "Invalid engagement type" });
    const rows = await storage.getEngagementRecipients(broadcastId, engagementType as any);
    res.json(rows);
  });

  app.delete("/api/admin/contacts/:id", requireAdmin, async (req, res) => {
    await storage.deleteContact(Number(req.params.id));
    res.json({ ok: true });
  });

  // Public unsubscribe endpoint — no auth needed, token proves intent.
  app.get("/api/unsubscribe", async (req, res) => {
    const { email, token } = req.query as { email?: string; token?: string };
    if (!email || !token || token !== unsubscribeToken(email)) {
      return res.status(400).send("Invalid unsubscribe link.");
    }
    await storage.unsubscribeContact(email);
    res.send(`<html><body style="font-family:sans-serif;text-align:center;padding:60px 20px"><h2>You're unsubscribed.</h2><p>You won't receive any more emails from MilitaryVoices.io.</p></body></html>`);
  });

  // ---- Admin: CRM broadcasts -------------------------------------------------

  // eventId query param scopes to an event; omit for global list
  app.get("/api/admin/broadcasts", requireAdmin, async (req, res) => {
    const eventId = req.query.eventId ? Number(req.query.eventId) : null;
    res.json(await storage.listBroadcasts(eventId));
  });

  app.post("/api/admin/broadcasts", requireAdmin, async (req, res) => {
    const { subject, bodyText, eventId, segment, sender, banner, scheduledFor, source, preheader } = req.body as { subject?: string; bodyText?: string; eventId?: number | null; segment?: string; sender?: string; banner?: string; scheduledFor?: string | null; source?: string; preheader?: string };
    if (!subject?.trim() || !bodyText?.trim()) return res.status(400).json({ error: "subject and bodyText are required." });
    const row = await storage.createBroadcast({ subject: subject.trim(), bodyText: bodyText.trim(), eventId: eventId ?? null, segment: segment ?? "contacts", sender: sender ?? "team", banner: banner ?? "welcome", scheduledFor: scheduledFor ?? null, source, preheader: preheader?.trim().slice(0, 200) });
    res.json(row);
  });

  app.put("/api/admin/broadcasts/:id", requireAdmin, async (req, res) => {
    const id = Number(req.params.id);
    const { subject, bodyText, segment, sender, banner, scheduledFor, source, preheader } = req.body as { subject?: string; bodyText?: string; segment?: string; sender?: string; banner?: string; scheduledFor?: string | null; source?: string; preheader?: string };
    const row = await storage.updateBroadcast(id, { subject: subject?.trim(), bodyText: bodyText?.trim(), segment, sender, banner, scheduledFor: scheduledFor ?? null, source, preheader: preheader?.trim().slice(0, 200) });
    if (!row) return res.status(404).json({ error: "Broadcast not found or already sent." });
    res.json(row);
  });

  /**
   * Copy one into a fresh draft.
   *
   * A sent broadcast is frozen — that's correct, its stats have to keep
   * meaning what they said. But "send that one again" is the most ordinary
   * thing to want, and without this the only route to it was retyping the
   * whole email. The copy is always a plain draft, never a cadence step: a
   * cadence slot holds exactly one template, and silently making a second
   * would leave two emails fighting over the same trigger.
   */
  app.post("/api/admin/broadcasts/:id/duplicate", requireAdmin, async (req, res) => {
    const id = Number(req.params.id);
    const eventId = req.query.eventId ? Number(req.query.eventId) : null;
    const source = (await storage.listBroadcasts(eventId)).find((b) => b.id === id);
    if (!source) return res.status(404).json({ error: "Broadcast not found." });
    const row = await storage.createBroadcast({
      subject: `${source.subject} (copy)`,
      bodyText: source.bodyText,
      eventId: source.eventId,
      segment: source.segment,
      sender: source.sender,
      banner: source.banner,
      scheduledFor: null,
      source: "manual",
      preheader: source.preheader,
    });
    res.json(row);
  });

  app.delete("/api/admin/broadcasts/:id", requireAdmin, async (req, res) => {
    await storage.deleteBroadcast(Number(req.params.id));
    res.json({ ok: true });
  });

  // Resolve a "member:N" sender to the team member row, or null for "team"/"rico"
  async function resolveTeamSender(sender: string) {
    if (!sender.startsWith("member:")) return null;
    const id = Number(sender.split(":")[1]);
    return isNaN(id) ? null : storage.getTeamMember(id);
  }

  app.post("/api/admin/broadcasts/:id/test", requireAdmin, async (req, res) => {
    const id = Number(req.params.id);
    const eventId = req.query.eventId ? Number(req.query.eventId) : null;
    const broadcastList = await storage.listBroadcasts(eventId);
    const broadcast = broadcastList.find((b) => b.id === id);
    if (!broadcast) return res.status(404).json({ error: "Broadcast not found." });

    // "Send test to me" should reach whoever pressed it. Their signed-in
    // address comes first; an explicit list wins over both, and the notify
    // address is only the last resort.
    const asked = String(req.body?.to ?? "")
      .split(/[,\s]+/)
      .map((s) => s.trim())
      .filter((s) => s.includes("@"))
      .slice(0, 5);
    const signedInAs = (req as any).adminEmail as string | undefined;
    const recipients = asked.length
      ? asked
      : [signedInAs || process.env.SIGNUP_NOTIFY_EMAIL || "appletonab@gmail.com"];

    const origin = `${req.protocol}://${req.get("host")}`;
    const senderMember = await resolveTeamSender(broadcast.sender ?? "team");
    const bannerTitle = await broadcastBannerTitle(broadcast.eventId ?? null);
    const firstBooking = broadcast.eventId
      ? (await storage.listSignups(broadcast.eventId)).find((x) => x.status !== "cancelled")
      : undefined;
    const evForSample = broadcast.eventId ? await storage.getEventById(broadcast.eventId) : null;
    const sampleSlotLabel =
      evForSample && firstBooking
        ? await slotTimeLabel(evForSample, firstBooking.slotIndex, firstBooking.timezone)
        : "";
    const results = await Promise.all(
      recipients.map(async (to) => ({
        to,
        ok: await sendBroadcastEmail({
          to,
          firstName: "Friend",
          // The tester's own booking if they have one, otherwise the first on
          // the board. A test whose merge field reads "your slot time" proves
          // only that the fallback works, which is not the thing being tested.
          slotLabel: (await slotLabelForEmail(broadcast.eventId, to)) || sampleSlotLabel,
          subject: `[TEST] ${broadcast.subject}`,
          bodyText: broadcast.bodyText,
          preheader: broadcast.preheader,
          unsubscribeUrl: `${origin}/unsubscribe?token=test`,
          // Signed for the tester's own address, so the remind-me link in a
          // test is the real one and can actually be clicked. A preview that
          // silently drops the control you are testing is not a preview.
          remindUrl: followUpUrl(req, to, id),
          sender: broadcast.sender ?? "team",
          banner: broadcast.banner ?? "welcome",
          senderMember: senderMember ?? undefined,
          bannerTitle,
        }),
      })),
    );
    res.json({ ok: results.every((r) => r.ok), to: recipients.join(", "), results });
  });

  app.post("/api/admin/broadcasts/:id/send", requireAdmin, async (req, res) => {
    const id = Number(req.params.id);
    const eventId = req.query.eventId ? Number(req.query.eventId) : null;
    const broadcastList = await storage.listBroadcasts(eventId);
    const broadcast = broadcastList.find((b) => b.id === id);

    if (!broadcast) return res.status(404).json({ error: "Broadcast not found." });
    if (broadcast.status === "sent") return res.status(409).json({ error: "Already sent." });

    if ((broadcast.segment === "signups" || broadcast.segment === "all") && !broadcast.eventId) {
      return res.status(400).json({ error: "segment='signups' requires an event-scoped broadcast." });
    }
    const recipients = await resolveBroadcastRecipients(broadcast);
    if (recipients.length === 0) return res.status(400).json({ error: "No recipients in the selected segment." });

    // Claimed first, so a second press or the hourly job can't send it again alongside this one. A "sending" one
    // whose sender stopped (past the lease) is carried on, skipping everyone it already reached.
    const claimed = await storage.claimBroadcast(id, ["draft", "scheduled"]);
    if (!claimed) return res.status(409).json({ error: "It's already going out." });

    const senderMember = await resolveTeamSender(claimed.sender ?? "team");
    const out = await deliverClaimedBroadcast(claimed, recipients, async (r) => ({
      to: r.email,
      firstName: r.firstName,
      slotLabel: r.slotLabel,
      subject: claimed.subject,
      bodyText: claimed.bodyText,
      preheader: claimed.preheader,
      unsubscribeUrl: unsubscribeUrl(req, r.email),
      remindUrl: followUpUrl(req, r.email, id),
      sender: claimed.sender ?? "team",
      banner: claimed.banner ?? "welcome",
      senderMember: senderMember ?? undefined,
    }));
    res.json(out);
  });

  // Broadcast stats (delivered/opened/clicked)
  app.get("/api/admin/broadcasts/:id/stats", requireAdmin, async (req, res) => {
    const stats = await storage.getBroadcastStats(Number(req.params.id));
    res.json(stats);
  });

  // Engaged contacts (opened or clicked) for a broadcast
  app.get("/api/admin/broadcasts/:id/engaged", requireAdmin, async (req, res) => {
    const types = (req.query.types as string ?? "opened,clicked").split(",").map((t) => t.trim()).filter(Boolean);
    const rows = await storage.getBroadcastSendsByEngagement(Number(req.params.id), types);
    res.json(rows);
  });

  /**
   * The email exactly as it will arrive, rendered but not sent.
   *
   * Returns the real HTML from the real renderer, so what the composer shows
   * and what lands in an inbox cannot disagree. Sent as a full document
   * because it is displayed in an iframe — the shell carries its own styles.
   */
  app.post("/api/admin/broadcasts/preview", requireAdmin, async (req, res) => {
    const { subject, bodyText, sender, banner, firstName, preheader } = req.body as {
      subject?: string; bodyText?: string; sender?: string; banner?: string; firstName?: string; preheader?: string;
    };
    const senderMember = await resolveTeamSender(sender ?? "team");
    const rendered = renderBroadcastEmail({
      to: "preview@militaryvoices.ai",
      firstName: (firstName ?? "Sam").trim() || "Sam",
      subject: subject ?? "",
      bodyText: bodyText ?? "",
      unsubscribeUrl: "#",
      sender,
      banner,
      senderMember,
      bannerTitle: await broadcastBannerTitle(Number(req.body?.eventId) || null),
      preheader,
    });
    res.type("html").send(rendered.html);
  });

  /**
   * Who is actually in a segment, by name and address.
   *
   * "Send to 84" is a number you have to take on trust. This is the list
   * behind it, so whoever presses send can look at who it reaches first — and
   * for `not-signed-up` in particular, can confirm it really has excluded the
   * people holding slots rather than believing the arithmetic.
   */
  app.get("/api/admin/segment-preview", requireAdmin, async (req, res) => {
    const segment = String(req.query.segment ?? "contacts");
    const eventId = req.query.eventId ? Number(req.query.eventId) : null;
    const people = await resolveBroadcastRecipients({
      segment,
      eventId,
      // The resolver only reads these two fields; the rest is shape.
    } as BroadcastRow);
    res.json({
      segment,
      count: people.length,
      people: people
        .slice(0, 500)
        .map((p) => ({ email: p.email, firstName: p.firstName }))
        .sort((a, b) => a.email.localeCompare(b.email)),
    });
  });

  // Resend webhook — receives email events in real time
  /**
   * Verify a Svix-signed webhook.
   *
   * The signature header is "v1,<base64 hmac>" — several of them while a
   * secret is rotating — and the secret is the HMAC *key*, never something
   * that appears in the header. The tracking webhook checked
   * `sig.includes(secret)`, which cannot ever be true, so every delivery,
   * open and click Resend sent us was answered 401 and retried into nothing.
   *
   * Written once here because it was written twice before: the inbound
   * endpoint had it right and this one had it wrong, and nothing made them
   * disagree out loud.
   */
  /**
   * Why a signed delivery was refused, or null when it checks out.
   *
   * The reason goes back in the 401 body, which Resend shows beside each
   * failed attempt — so "every open since yesterday was 401" can be read off
   * their dashboard as "no raw body" rather than guessed at from here.
   */
  function svixFailure(req: Request, secret: string): string | null {
    if (!secret) return null; // unset means "not checking", as before
    const id = req.get("svix-id") ?? "";
    const ts = req.get("svix-timestamp") ?? "";
    const sigHeader = req.get("svix-signature") ?? "";
    const raw = (req as any).rawBody as Buffer | undefined;
    if (!id || !ts || !sigHeader) return "missing svix headers";
    if (!raw || raw.length === 0) return "no raw body to verify";
    // Five minutes, so a captured POST cannot be replayed at us tomorrow.
    if (Math.abs(Date.now() / 1000 - Number(ts)) > 300) return "timestamp outside five minutes";
    const key = Buffer.from(secret.replace(/^whsec_/, ""), "base64");
    const expected = crypto.createHmac("sha256", key).update(`${id}.${ts}.${raw.toString("utf8")}`).digest("base64");
    const ok = sigHeader
      .split(" ")
      .map((p) => p.split(",")[1])
      .filter(Boolean)
      .some((sig) => {
        const a = Buffer.from(sig);
        const b = Buffer.from(expected);
        return a.length === b.length && crypto.timingSafeEqual(a, b);
      });
    return ok ? null : "signature does not match";
  }
  function svixVerified(req: Request, secret: string): boolean {
    return svixFailure(req, secret) === null;
  }

  app.post("/api/webhooks/resend", async (req, res) => {
    const refused = svixFailure(req, process.env.RESEND_WEBHOOK_SECRET ?? "");
    if (refused) return res.status(401).json({ reason: refused });
    const event = req.body as {
      type?: string;
      data?: { email_id?: string; url?: string; created_at?: string; click?: { link?: string; timestamp?: string } };
    };
    const emailId = event?.data?.email_id;
    if (!event?.type || !emailId) return res.status(400).end();
    const eventType = event.type.replace("email.", ""); // "email.opened" → "opened"
    const occurredAt = event.data?.created_at ?? new Date().toISOString();
    // Resend puts the clicked link at data.click.link, not data.url — reading
    // only the latter is why every click we have recorded has a blank URL and
    // we cannot say which link people actually followed.
    const url = event.data?.click?.link ?? event.data?.url ?? "";
    await storage.recordBroadcastEvent(emailId, eventType, occurredAt, url);
    if (eventType === "opened" || eventType === "clicked") {
      const email = await storage.getEmailByResendId(emailId);
      if (email) await storage.advanceLifecycle(email, "engaged");
    }
    res.json({ ok: true });
  });

  /**
   * Fill in the sends Resend knows about and we do not.
   *
   * Three kinds of email left no send row: the automatic ones before today,
   * the hand-written ones before this morning, and the co-host ask filed
   * after the fact with no ids. Resend still holds every one of them, with the
   * address, the subject and the last thing that happened to it. Matching on
   * subject and address gives each its id — and the webhook events already
   * stored against that id, which we could not attach to anything, start
   * counting.
   *
   * Paid for by whoever presses the button: up to ten pages of a hundred,
   * stopping at `days` back.
   */
  async function syncResend(opts: { onlyBroadcastId?: number; days?: number }) {
    type Item = { id: string; to?: string[]; subject?: string; created_at: string; last_event?: string };
    const since = Date.now() - (opts.days ?? 14) * 86400_000;
    const featured = await storage.getFeaturedEvent();
    const known = await storage.listSendResendIds();
    const sent = await storage.listSentBroadcasts();

    // The automatic emails are recognised by their subject line, since their
    // rows carry a label rather than the subject that went out.
    const cadenceOf = (subject: string) =>
      subject.startsWith("You're on the schedule:") ? "confirmation"
      : /: your slot is /.test(subject) ? "prep"
      : subject.startsWith("Two days:") ? "final"
      : subject.startsWith("You're on soon:") ? "onair"
      : null;
    const findFor = (subject: string, at: number): BroadcastRow | undefined => {
      const kind = cadenceOf(subject);
      if (kind) return sent.find((b) => b.source === `cadence:${kind}` && b.eventId === featured.id);
      // Same subject, nearest send time: a subject reused a week later is a
      // different campaign.
      return sent
        .filter((b) => b.subject === subject && b.sentAt && Math.abs(Date.parse(b.sentAt) - at) < 3 * 86400_000)
        .sort((x, y) => Math.abs(Date.parse(x.sentAt!) - at) - Math.abs(Date.parse(y.sentAt!) - at))[0];
    };
    // What a last event implies: a clicked email was opened and delivered.
    // Stats count distinct ids per type, so a copy the webhook already stored
    // does not count twice.
    const implied: Record<string, string[]> = {
      delivered: ["delivered"], opened: ["opened", "delivered"], clicked: ["clicked", "opened", "delivered"],
      bounced: ["bounced"], complained: ["complained", "delivered"],
    };

    let scanned = 0, matched = 0, unmatched = 0, skipped = 0, failed = 0;
    let after: string | undefined;
    for (let page = 0; page < 10; page++) {
      const res = (await resendApiGet(`/emails?limit=100${after ? `&after=${after}` : ""}`)) as { data?: Item[]; has_more?: boolean } | null;
      if (!res?.data?.length) break;
      let stop = false;
      for (const m of res.data) {
        scanned++;
        const at = Date.parse(m.created_at);
        if (at < since) { stop = true; break; }
        if (known.has(m.id)) continue;
        const to = m.to?.[0];
        if (!to) continue;
        const b = findFor(m.subject ?? "", at);
        if (!b || (opts.onlyBroadcastId && b.id !== opts.onlyBroadcastId)) { unmatched++; continue; }
        // One bad row must not stop the other nine hundred.
        try {
          if (!(await storage.attachSend(b.id, to, m.id, new Date(at).toISOString()))) { skipped++; continue; }
          for (const type of implied[m.last_event ?? ""] ?? []) {
            await storage.recordBroadcastEvent(m.id, type, new Date(at).toISOString());
          }
          known.add(m.id);
          matched++;
        } catch (err) {
          failed++;
          console.error(`sync-resend: could not file ${m.id} (${to}, "${m.subject}"):`, (err as Error).message);
        }
      }
      if (stop || !res.has_more) break;
      after = res.data[res.data.length - 1].id;
    }
    return { scanned, matched, unmatched, skipped, failed };
  }

  app.post("/api/admin/emails/sync-resend", requireAdmin, async (req, res) => {
    try {
      res.json(await syncResend({ days: Number(req.body?.days) || 14 }));
    } catch (err) {
      res.status(502).json({ message: (err as Error).message });
    }
  });

  app.post("/api/admin/broadcasts/:id/sync-resend", requireAdmin, async (req, res) => {
    try {
      res.json(await syncResend({ onlyBroadcastId: Number(req.params.id) }));
    } catch (err) {
      res.status(502).json({ message: (err as Error).message });
    }
  });

  // ---- CRM: Segments ----------------------------------------------------------

  app.get("/api/admin/segments", requireAdmin, async (req, res) => {
    const eventId = req.query.eventId ? Number(req.query.eventId) : null;
    res.json(await storage.listSegments(eventId));
  });

  app.post("/api/admin/segments", requireAdmin, async (req, res) => {
    const { eventId, name, filterJson } = req.body as { eventId?: number; name: string; filterJson: object };
    if (!name?.trim()) return res.status(400).json({ error: "name required" });
    res.json(await storage.createSegment(eventId ?? null, name.trim(), filterJson ?? {}));
  });

  app.delete("/api/admin/segments/:id", requireAdmin, async (req, res) => {
    await storage.deleteSegment(Number(req.params.id));
    res.json({ ok: true });
  });

  // Resolve a segment filter to a list of {email, firstName}
  app.post("/api/admin/segments/resolve", requireAdmin, async (req, res) => {
    const filter = req.body as { broadcastId?: number; eventTypes?: string[]; excludeSignupEventId?: number };
    res.json(await storage.resolveSegment(filter));
  });

  // ---- CRM: Contact lifecycle & history ---------------------------------------

  app.get("/api/admin/contacts/:email/history", requireAdmin, async (req, res) => {
    res.json(await storage.getContactHistory(decodeURIComponent(String(req.params.email))));
  });

  app.patch("/api/admin/contacts/:email/lifecycle", requireAdmin, async (req, res) => {
    const { stage } = req.body as { stage: string };
    await storage.advanceLifecycle(decodeURIComponent(String(req.params.email)), stage);
    res.json({ ok: true });
  });

  // ---- AI: Draft broadcast email ----------------------------------------------

  app.post("/api/admin/ai/draft-email", requireAdmin, async (req, res) => {
    const { prompt, context } = req.body as { prompt: string; context?: string };
    if (!prompt?.trim()) return res.status(400).json({ error: "prompt required" });
    const Anthropic = (await import("@anthropic-ai/sdk")).default;
    const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
    const systemPrompt = `You are an email copywriter for MilitaryVoices.io — a platform celebrating military and veteran podcasters. Write broadcast emails that are warm, direct, and community-focused. Always return a JSON object with two fields: "subject" (the email subject line, no quotes around it) and "body" (the email body as plain text with blank lines between paragraphs). The body should start with "Hi {{First_Name}}," on the first line. Keep it concise: 3-5 short paragraphs max. Do not include an unsubscribe line or signature — those are added automatically.${context ? `\n\nContext about this broadcast: ${context}` : ""}`;
    const msg = await client.messages.create({
      model: "claude-opus-5",
      max_tokens: 1024,
      messages: [{ role: "user", content: `Write a broadcast email for this: ${prompt}` }],
      system: systemPrompt,
    });
    const text = msg.content.find((c) => c.type === "text")?.text ?? "";
    // Extract JSON from the response
    const match = text.match(/\{[\s\S]*\}/);
    if (!match) return res.status(500).json({ error: "Model did not return valid JSON", raw: text });
    try {
      const parsed = JSON.parse(match[0]) as { subject: string; body: string };
      res.json(parsed);
    } catch {
      res.status(500).json({ error: "Could not parse model response", raw: text });
    }
  });

  // ---- Event team management --------------------------------------------------

  app.get("/api/admin/events/:id/team", requireAdmin, async (req, res) => {
    res.json(await storage.listEventTeam(Number(req.params.id)));
  });

  /**
   * The crew invite. Someone added to the team with an email gets told what
   * they are on the crew for and how to get in: the podcaster sign-in works
   * for any address, and the crew list lets them into the green room and
   * lets them take scenes there. Sent when they are added, and again from
   * the card whenever a person asks for it.
   */
  async function sendCrewInvite(eventId: number, member: { id: number; name: string; title: string; email: string }): Promise<string | null> {
    const to = member.email.trim().toLowerCase();
    if (!to.includes("@")) return null;
    const ev = await storage.getEventById(eventId);
    const eventName = ev?.name?.trim() || "The Podcast Marathon";
    const studio = (await storage.listStudios(eventId))[0];
    const first = member.name.trim().split(/\s+/)[0] || "there";
    const day = ev ? new Intl.DateTimeFormat("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: "America/New_York" }).format(new Date(ev.startAtUtc)) : "";
    const start = ev ? new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", timeZone: "America/New_York" }).format(new Date(ev.startAtUtc)) : "";
    const green = `${PUBLIC_ORIGIN}/studio${studio ? `?studioId=${studio.id}` : ""}`;
    const subject = `You're on the crew: ${eventName}`;
    const text = `${first},

You're on the crew for ${eventName} as ${member.title}${day ? ` — ${day}, first show ${start} Eastern` : ""}.

How to get in:

1. Go to ${PUBLIC_ORIGIN}/host/dashboard and sign in with this address (${to}). We email you a 6-digit code; no password.
2. Open the green room: ${green}. As crew you're let in without a slot, and you can take scenes from the rail on the right.
3. The day's running order is at ${PUBLIC_ORIGIN}/agenda.

Reply to this email with any question, and someone will get back to you as soon as possible.

The ${eventName} team`;
    const html = `<p>${esc(first)},</p>
<p>You're on the crew for <strong>${esc(eventName)}</strong> as <strong>${esc(member.title)}</strong>${day ? ` — ${esc(day)}, first show ${esc(start)} Eastern` : ""}.</p>
<p><strong>How to get in</strong></p>
<ol>
  <li>Go to <a href="${PUBLIC_ORIGIN}/host/dashboard">${PUBLIC_ORIGIN.replace(/^https?:\/\//, "")}/host/dashboard</a> and sign in with this address (${esc(to)}). We email you a 6-digit code; no password.</li>
  <li>Open the <a href="${green}">green room</a>. As crew you're let in without a slot, and you can take scenes from the rail on the right.</li>
  <li>The day's running order is on the <a href="${PUBLIC_ORIGIN}/agenda">agenda</a>.</li>
</ol>
<p style="margin:22px 0"><a href="${green}" style="background:#053877;color:#fff;padding:12px 22px;border-radius:999px;text-decoration:none;font-weight:700;display:inline-block">Open the green room</a></p>
<p>Reply to this email with any question, and someone will get back to you as soon as possible.</p>
<p>The ${esc(eventName)} team</p>`;
    const id = await sendOneOffEmail({ kind: "crew-invite", to, subject, text, html: emailShell({ banner: EMAIL_BANNERS.podcasters, eyebrow: `${eventName} · crew`, heading: subject, body: html }) });
    if (id) {
      try { await storage.recordOneOffSend({ eventId, subject, bodyText: text, sender: "team", banner: "podcasters", email: to, resendId: id }); } catch (err) { console.error("Crew invite sent but not logged:", err); }
    }
    return id;
  }

  // ---- Chat with Alex: say it, she drafts it, you send it ---------------------
  app.post("/api/admin/chat", requireAdmin, async (req, res) => {
    const eventId = Number(req.body?.eventId) || (await storage.getFeaturedEvent()).id;
    const turns = (Array.isArray(req.body?.messages) ? req.body.messages : []) as ChatTurn[];
    const clean = turns.filter((t) => (t.role === "user" || t.role === "assistant") && typeof t.content === "string").map((t) => ({ role: t.role, content: t.content.slice(0, 4000) }));
    if (clean.length === 0 || clean[clean.length - 1].role !== "user") return res.status(400).json({ message: "Say something first." });
    try {
      res.json(await adminChat(eventId, clean));
    } catch (err) {
      res.status(502).json({ message: (err as Error).message });
    }
  });

  /** The draft from the chat, sent. Alex signs as herself; the others as themselves. */
  /**
   * Put one video in every podcaster's Library (the lineup of the featured
   * event): the same stored file, a row each, so it plays and downloads from
   * their own account. Skips anyone who already has it.
   */
  /**
   * One podcaster's own segment, cut from the day's recording, into their
   * Library with Pōstify queued (show day: on us).
   */
  app.post("/api/admin/library/add", requireAdmin, async (req, res) => {
    const email = String(req.body?.email ?? "").trim().toLowerCase();
    const storageKey = String(req.body?.storageKey ?? "");
    if (!/^[^@\s]+@[^@\s]+$/.test(email)) return res.status(400).json({ message: "Whose Library?" });
    if (!/^studio\/[\w.-]+$/.test(storageKey)) return res.status(400).json({ message: "That isn't one of the studio's files." });
    const title = String(req.body?.title ?? "").trim().slice(0, 140) || "From The Podcast Marathon";
    const have = (await storage.listRecordingsByEmail(email)).find((r) => r.url === storageKey);
    if (have) return res.json({ id: have.id, existed: true });
    const row = await storage.createUploadedRecording({ email, title, storageKey, durationSec: Number(req.body?.durationSec) || 0, sizeBytes: Number(req.body?.sizeBytes) || 0, free: true, queue: req.body?.queue !== false });
    res.json({ id: row.id });
  });

  app.post("/api/admin/library/share", requireAdmin, async (req, res) => {
    const storageKey = String(req.body?.storageKey ?? "");
    if (!/^studio\/[\w.-]+$/.test(storageKey)) return res.status(400).json({ message: "That isn't one of the studio's files." });
    const title = String(req.body?.title ?? "").trim().slice(0, 140) || "From MilitaryVoices";
    const ev = await storage.getFeaturedEvent();
    const emails = Array.from(new Set((await storage.listSignups(ev.id)).filter((x) => x.status !== "cancelled").map((x) => x.email.trim().toLowerCase()).filter((e) => e.includes("@") && !/militaryvoices?\.ai$/.test(e))));
    let added = 0;
    for (const email of emails) {
      if ((await storage.listRecordingsByEmail(email)).some((r) => r.url === storageKey)) continue;
      await storage.createUploadedRecording({ email, title, storageKey, durationSec: Number(req.body?.durationSec) || 0, sizeBytes: Number(req.body?.sizeBytes) || 0, free: false, queue: false });
      added++;
    }
    res.json({ added, podcasters: emails.length });
  });

  /** The watch page's music before the show: one of our licensed tracks (Rocket by Sonda, Uppbeat), signed for an hour. */
  app.get("/api/public/watch-music", async (_req, res) => {
    const tracks = await storage.listMusic();
    const t = tracks.find((x) => x.url && /rocket/i.test(x.name)) ?? tracks.find((x) => x.url);
    if (!t) return res.status(404).json({ message: "No music." });
    res.set("Cache-Control", "no-store");
    res.redirect(302, await signedRecordingUrl(t.url, 3600));
  });

  /** Thumbs up from the watch page: a running count for the day. */
  const thumbsKey = "watch_thumbs";
  app.get("/api/public/thumbs", async (_req, res) => {
    res.set("Cache-Control", "no-store");
    res.json({ count: Number((await storage.getSetting(thumbsKey)) ?? 0) || 0 });
  });
  const thumbsSeen = new Map<string, number>();
  app.post("/api/public/thumbs", async (req, res) => {
    // One a minute from any one address, so a held-down button doesn't count.
    const ip = String(req.headers["x-forwarded-for"] ?? req.ip ?? "").split(",")[0].trim();
    const last = thumbsSeen.get(ip) ?? 0;
    const n = Number((await storage.getSetting(thumbsKey)) ?? 0) || 0;
    if (Date.now() - last < 60_000) return res.json({ count: n });
    thumbsSeen.set(ip, Date.now());
    await storage.setSetting(thumbsKey, String(n + 1));
    res.json({ count: n + 1 });
  });

  app.post("/api/admin/chat/send", requireAdmin, async (req, res) => {
    const to = String(req.body?.to ?? "").trim().toLowerCase();
    const subject = String(req.body?.subject ?? "").trim().slice(0, 200);
    const text = String(req.body?.text ?? "").trim();
    const from = ["alex", "riccoh", "michael", "team"].includes(String(req.body?.from)) ? String(req.body.from) : "alex";
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(to) || !subject || !text) return res.status(400).json({ message: "Need a recipient, a subject and the words." });
    const paragraphs = text.split(/\n{2,}/).map((p) => `<p>${esc(p).replace(/\n/g, "<br>")}</p>`).join("");
    const body = from === "alex" ? paragraphs.replace(/<p>Alex<\/p>\s*$/, "") + alexSignatureHtml() : paragraphs;
    const html = emailShell({ banner: EMAIL_BANNERS.podcasters, eyebrow: "MilitaryVoices.io", heading: subject.replace(/^re:\s*/i, ""), body });
    const named = from === "michael" ? { from: "Michael <michael@militaryvoices.ai>", replyTo: "michael@militaryvoices.ai" } : {};
    // Threads under their latest message to us, when there is one. A copy
    // (`standalone`) stands on its own and leaves their messages waiting.
    const latest = req.body?.standalone ? undefined : (await storage.listInboundByEmail(to))[0];
    const headers: Record<string, string> = {};
    if (latest?.messageId) { headers["In-Reply-To"] = latest.messageId; headers["References"] = latest.messageId; }
    // A group send (copy: false) doesn't copy the sender on every one: they're usually on the list themselves.
    // A file with it: only from our own storage (the site, or its Supabase files), never any address.
    const attachments = (Array.isArray(req.body?.attachments) ? req.body.attachments : [])
      .map((a: { filename?: unknown; url?: unknown }) => ({ filename: String(a?.filename ?? "").replace(/[^\w .-]/g, "").slice(0, 120), path: String(a?.url ?? "") }))
      .filter((a: { filename: string; path: string }) => a.filename && /^https:\/\/(www\.militaryvoices\.(?:ai|io)|npprvgnojjgfrvsbedkc\.supabase\.co)\//.test(a.path))
      .slice(0, 3);
    const id = await sendOneOffEmail({ kind: req.body?.standalone ? "chat-copy" : "chat-send", to, subject, html, text, headers, ...named, bcc: req.body?.copy === false ? undefined : bccFor(from, to), ...(attachments.length ? { attachments } : {}) });
    if (!id) return res.status(502).json({ message: "The mail provider didn't accept it." });
    const featured = await storage.getFeaturedEvent();
    const team = await storage.listEventTeam(featured.id);
    const sender = from === "riccoh" ? "member:1" : from === "michael" ? `member:${team.find((m) => /michael/i.test(m.name))?.id ?? 3}` : from === "alex" ? "alex" : "team";
    try { await storage.recordOneOffSend({ eventId: featured.id, subject, bodyText: text, sender, banner: "podcasters", email: to, resendId: id }); } catch (err) { console.error("Chat send not logged:", err); }
    // If they were waiting on a person, they are not any more.
    if (latest && (latest.status === "new" || latest.status === "drafted")) {
      await storage.updateInbound(latest.id, { status: "sent", archived: true, repliedAt: new Date().toISOString(), replyResendId: id, replyFrom: from, replyText: text });
    }
    res.json({ ok: true, id });
  });

  /**
   * A sponsor's link, counted. /go/sponsor/8?src=agenda notes the click and
   * sends the visitor on to the sponsor's site. Every place we link a sponsor
   * points here, so "how many people clicked" has one answer.
   */
  app.get("/go/sponsor/:id", async (req, res) => {
    noStore(res);
    const id = Number(req.params.id);
    const sponsor = (await storage.listSponsors(false)).find((x) => x.id === id);
    if (!sponsor || !/^https?:\/\//.test(sponsor.url)) return res.redirect("/sponsors");
    storage.recordSponsorClick(id, String(req.query.src ?? "link"), String(req.get("referer") ?? ""), String(req.get("user-agent") ?? "")).catch(() => {});
    res.redirect(302, sponsor.url);
  });

  // ---- Social calendar: one post per podcaster from Riccoh's accounts --------
  /** Whose accounts the calendar posts from. */
  const SOCIAL_POSTER_EMAIL = "riccoh.player@drphil.tv";
  const SOCIAL_PLATFORMS = "facebook,instagram,linkedin";
  const socialFmt = (iso: string, opts: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", ...opts }).format(new Date(iso));
  /** An Eastern wall-clock time on a given Eastern date, as UTC. */
  function easternAt(dayIso: string, hour: number, minute = 0): Date {
    const [y, m, d] = dayIso.split("-").map(Number);
    const guess = new Date(Date.UTC(y, m - 1, d, hour, minute));
    const offsetMin = (guess.getTime() - new Date(guess.toLocaleString("en-US", { timeZone: "America/New_York" })).getTime()) / 60_000;
    return new Date(guess.getTime() + offsetMin * 60_000);
  }
  function socialCaption(signup: SignupRow, ev: EventRow, profile?: { branch?: string; serviceStatus?: string }): string {
    const start = new Date(Date.parse(ev.startAtUtc) + signup.slotIndex * ev.slotMinutes * 60_000).toISOString();
    const when = `${socialFmt(start, { weekday: "long", month: "long", day: "numeric" })} at ${socialFmt(start, { hour: "numeric", minute: "2-digit" })} ET`;
    const who = [signup.hostName.trim(), [profile?.branch, profile?.serviceStatus].filter(Boolean).join(", ")].filter(Boolean).join(", ");
    const show = signup.podcastName.trim() || signup.hostName.trim();
    return `On the lineup: ${show} with ${who}. ${when} on The Podcast Marathon, 26.2 miles of military and veteran stories, live and back to back for National Military Podcast Day.

Watch at militaryvoices.io/agenda

#NationalMilitaryPodcastDay #ThePodcastMarathon`;
  }
  async function socialPostsView(eventId: number) {
    const rows = await storage.listSocialPosts(eventId);
    const signups = await storage.listSignups(eventId);
    return rows.map((r) => {
      const sg = signups.find((x) => x.id === r.signupId);
      return {
        ...r,
        podcastName: sg?.podcastName ?? (r.imageUrl ? "The Podcast Marathon" : "?"),
        hostName: sg?.hostName ?? "Riccoh Player",
        slotIndex: sg?.slotIndex ?? -1,
        imageUrl: r.imageUrl || `${PUBLIC_ORIGIN}/og/slot/${r.signupId}.jpg?size=square`,
        whenLabel: `${socialFmt(r.scheduledAt, { weekday: "short", month: "short", day: "numeric" })} · ${socialFmt(r.scheduledAt, { hour: "numeric", minute: "2-digit" })} ET`,
        dayKey: socialFmt(r.scheduledAt, { year: "numeric", month: "2-digit", day: "2-digit" }),
      };
    });
  }
  app.get("/api/admin/social-posts", requireAdmin, async (req, res) => {
    noStore(res);
    const eventId = Number(req.query.eventId) || (await storage.getFeaturedEvent()).id;
    res.json(await socialPostsView(eventId));
  });
  /**
   * Plan the calendar: every podcaster without a post gets one, in lineup
   * order, two a day at 9:00 AM and 3:00 PM Eastern, from the next open
   * time. Ceremonies and the house slot are left out. Nothing is posted here;
   * the rows sit as proposals until they are approved.
   */
  app.post("/api/admin/social-posts/plan", requireAdmin, async (req, res) => {
    const eventId = Number(req.body?.eventId) || (await storage.getFeaturedEvent()).id;
    const ev = await storage.getEventById(eventId);
    if (!ev) return res.status(404).json({ message: "No such event." });
    const existing = new Set((await storage.listSocialPosts(eventId)).map((r) => r.signupId));
    const skipEmails = new Set(["hello@militaryvoice.ai", "hello@militaryvoices.ai", "andrew@smartloads.io"]);
    const lineup = (await storage.listSignups(eventId))
      .filter((s) => s.status !== "cancelled" && !skipEmails.has(s.email.trim().toLowerCase()) && !existing.has(s.id))
      .sort((a, b) => a.slotIndex - b.slotIndex);
    // The next open time: today's 3 PM if it is still ahead, else today at
    // 5 PM if asked for this afternoon and it's before 5, else tomorrow 9 AM.
    const now = Date.now();
    const todayEt = socialFmt(new Date(now).toISOString(), { year: "numeric", month: "2-digit", day: "2-digit" });
    const [mm, dd, yyyy] = todayEt.split("/"); const today = `${yyyy}-${mm}-${dd}`;
    const dayAfter = (iso: string, n: number) => { const d = new Date(`${iso}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
    const slots: Date[] = [];
    let day = today; let i = 0;
    while (slots.length < lineup.length && i < 60) {
      for (const [h, m] of [[9, 0], [15, 0], [17, 0]] as const) {
        const t = easternAt(day, h, m);
        if (t.getTime() < now + 10 * 60_000) continue;
        // 5 PM is only a stand-in for a first day whose 3 PM has passed.
        if (h === 17 && !(day === today && easternAt(day, 15).getTime() < now)) continue;
        slots.push(t);
        if (slots.length >= lineup.length) break;
      }
      day = dayAfter(day, 1); i++;
    }
    const rows: Array<{ eventId: number; signupId: number; scheduledAt: string; platforms: string; caption: string }> = [];
    for (let k = 0; k < lineup.length && k < slots.length; k++) {
      const s = lineup[k];
      const profile = await storage.getProfileByEmail(s.email.trim().toLowerCase());
      rows.push({ eventId, signupId: s.id, scheduledAt: slots[k].toISOString(), platforms: SOCIAL_PLATFORMS, caption: socialCaption(s, ev, profile ?? undefined) });
    }
    const created = await storage.createSocialPosts(rows);
    res.json({ planned: created.length, posts: await socialPostsView(eventId) });
  });
  /** One post of our own on the calendar: a picture, a caption, a time, the networks. */
  app.post("/api/admin/social-posts", requireAdmin, async (req, res) => {
    const eventId = Number(req.body?.eventId) || (await storage.getFeaturedEvent()).id;
    const signupId = Number(req.body?.signupId) || 0;
    const scheduledAt = typeof req.body?.scheduledAt === "string" && !Number.isNaN(Date.parse(req.body.scheduledAt)) ? new Date(req.body.scheduledAt).toISOString() : "";
    const caption = typeof req.body?.caption === "string" ? req.body.caption.slice(0, 2000) : "";
    const imageUrl = typeof req.body?.imageUrl === "string" && /^https?:\/\//.test(req.body.imageUrl) ? req.body.imageUrl : "";
    const platforms = typeof req.body?.platforms === "string" && req.body.platforms ? req.body.platforms : SOCIAL_PLATFORMS;
    if (!scheduledAt || !caption) return res.status(400).json({ message: "Need a time and a caption." });
    const [row] = await storage.createSocialPosts([{ eventId, signupId, scheduledAt, platforms, caption, imageUrl }]);
    res.json(row);
  });
  app.patch("/api/admin/social-posts/:id", requireAdmin, async (req, res) => {
    const row = await storage.getSocialPost(Number(req.params.id));
    if (!row) return res.status(404).json({ message: "No such post." });
    if (row.status !== "proposed") return res.status(409).json({ message: "Take it off the schedule before changing it." });
    const patch: Partial<SocialPostRow> = {};
    if (typeof req.body?.caption === "string") patch.caption = req.body.caption.slice(0, 2000);
    if (typeof req.body?.scheduledAt === "string" && !Number.isNaN(Date.parse(req.body.scheduledAt))) patch.scheduledAt = new Date(req.body.scheduledAt).toISOString();
    if (typeof req.body?.platforms === "string") patch.platforms = req.body.platforms.split(",").map((p: string) => p.trim()).filter((p: string) => ["facebook", "instagram", "linkedin", "x", "threads", "tiktok", "youtube"].includes(p)).join(",");
    res.json(await storage.updateSocialPost(row.id, patch));
  });
  /** Approve: hand the post to the scheduler. A time already past goes now. */
  async function approveSocialPost(id: number, by: string): Promise<{ ok: boolean; error?: string }> {
    const row = await storage.getSocialPost(id);
    if (!row || row.status !== "proposed") return { ok: false, error: "Not waiting for approval." };
    const poster = await storage.getProfileByEmail(SOCIAL_POSTER_EMAIL);
    if (!poster?.uploadPostUsername) return { ok: false, error: "Riccoh's social accounts aren't connected." };
    const inFuture = Date.parse(row.scheduledAt) > Date.now() + 2 * 60_000;
    try {
      const result = await publishPhoto({
        username: poster.uploadPostUsername,
        platforms: row.platforms.split(",").filter(Boolean),
        photoUrl: row.imageUrl || `${PUBLIC_ORIGIN}/og/slot/${row.signupId}.jpg?size=square`,
        title: row.caption.split("\n")[0].slice(0, 200),
        description: row.caption,
        // Instagram posts the title as its caption, so without this it got only the first line.
        instagramCaption: row.caption,
        ...(inFuture ? { scheduledDate: row.scheduledAt.replace(/\.\d{3}Z$/, "Z"), timezone: "UTC" } : {}),
      });
      const jobId = String((result as any)?.job_id ?? "");
      await storage.updateSocialPost(id, { status: inFuture ? "scheduled" : "posted", jobId, approvedBy: by, approvedAt: new Date().toISOString(), postedAt: inFuture ? "" : new Date().toISOString(), error: "" });
      return { ok: true };
    } catch (err) {
      const msg = (err as Error).message;
      await storage.updateSocialPost(id, { status: "failed", error: msg });
      return { ok: false, error: msg };
    }
  }
  app.post("/api/admin/social-posts/:id/approve", requireAdmin, async (req, res) => {
    const r = await approveSocialPost(Number(req.params.id), getAdminEmail(req) ?? "admin");
    if (!r.ok) return res.status(409).json({ message: r.error });
    res.json(await storage.getSocialPost(Number(req.params.id)));
  });
  app.post("/api/admin/social-posts/approve-all", requireAdmin, async (req, res) => {
    const eventId = Number(req.body?.eventId) || (await storage.getFeaturedEvent()).id;
    const by = getAdminEmail(req) ?? "admin";
    const out: Array<{ id: number; ok: boolean; error?: string }> = [];
    for (const row of await storage.listSocialPosts(eventId)) {
      if (row.status !== "proposed") continue;
      out.push({ id: row.id, ...(await approveSocialPost(row.id, by)) });
    }
    res.json({ results: out, posts: await socialPostsView(eventId) });
  });
  app.post("/api/admin/social-posts/:id/skip", requireAdmin, async (req, res) => {
    const row = await storage.getSocialPost(Number(req.params.id));
    if (!row) return res.status(404).json({ message: "No such post." });
    if (row.status === "scheduled" && row.jobId) { try { await cancelScheduledPost(row.jobId); } catch (err) { return res.status(502).json({ message: `Couldn't take it back: ${(err as Error).message}` }); } }
    res.json(await storage.updateSocialPost(row.id, { status: "skipped", jobId: "" }));
  });
  /** Back to a proposal: a scheduled job is cancelled, a skipped one revived. */
  app.post("/api/admin/social-posts/:id/reopen", requireAdmin, async (req, res) => {
    const row = await storage.getSocialPost(Number(req.params.id));
    if (!row) return res.status(404).json({ message: "No such post." });
    if (row.status === "scheduled" && row.jobId) { try { await cancelScheduledPost(row.jobId); } catch (err) { return res.status(502).json({ message: `Couldn't take it back: ${(err as Error).message}` }); } }
    if (row.status === "posted") return res.status(409).json({ message: "It has already gone out." });
    res.json(await storage.updateSocialPost(row.id, { status: "proposed", jobId: "", error: "", approvedBy: "", approvedAt: "" }));
  });

  // ---- Show sponsors: a company on a slot ------------------------------------
  app.get("/api/admin/show-sponsors", requireAdmin, async (req, res) => {
    noStore(res);
    const eventId = Number(req.query.eventId) || (await storage.getFeaturedEvent()).id;
    const ev = await storage.getEventById(eventId);
    const rows = await storage.listShowSponsors(eventId);
    const companies = await storage.listSponsors(false, [eventId, 0]);
    const signups = await storage.listSignups(eventId);
    const at = (slot: number) => ev ? new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", timeZone: "America/New_York" }).format(new Date(Date.parse(ev.startAtUtc) + slot * ev.slotMinutes * 60_000)) + " ET" : "";
    const clicks = await storage.countSponsorClicks();
    res.json(rows.map((r) => {
      const c = companies.find((x) => x.id === r.sponsorId);
      const sg = r.signupId != null ? signups.find((x) => x.id === r.signupId) : undefined;
      return {
        id: r.id, sponsorId: r.sponsorId, sponsorName: c?.name ?? "?", logoUrl: c?.logoUrl ?? "", url: c?.url ?? "",
        clicks: clicks.get(r.sponsorId)?.total ?? 0, clicksBySource: clicks.get(r.sponsorId)?.bySource ?? {},
        trackedUrl: `${PUBLIC_ORIGIN}/go/sponsor/${r.sponsorId}`,
        signupId: r.signupId, slotIndex: sg?.slotIndex ?? null, slotLabel: sg ? at(sg.slotIndex) : "slot to be chosen",
        podcastName: sg?.podcastName ?? "", hostName: sg?.hostName ?? "", readLine: r.readLine, createdAt: r.createdAt,
      };
    }));
  });
  app.get("/api/admin/show-sponsors/slots", requireAdmin, async (req, res) => {
    noStore(res);
    const eventId = Number(req.query.eventId) || (await storage.getFeaturedEvent()).id;
    const ev = await storage.getEventById(eventId);
    if (!ev) return res.json([]);
    const total = Math.floor((ev.durationHours * 60) / ev.slotMinutes);
    const at = (slot: number) => new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", timeZone: "America/New_York" }).format(new Date(Date.parse(ev.startAtUtc) + slot * ev.slotMinutes * 60_000)) + " ET";
    res.json((await storage.listSignups(eventId)).filter((s) => s.status !== "cancelled" && s.slotIndex < total).sort((a, b) => a.slotIndex - b.slotIndex)
      .map((s) => ({ id: s.id, slotIndex: s.slotIndex, label: at(s.slotIndex), podcastName: s.podcastName, hostName: s.hostName })));
  });
  app.post("/api/admin/show-sponsors", requireAdmin, async (req, res) => {
    const eventId = Number(req.body?.eventId) || (await storage.getFeaturedEvent()).id;
    const sponsorId = Number(req.body?.sponsorId);
    const signupId = req.body?.signupId == null || req.body.signupId === "" ? null : Number(req.body.signupId);
    if (!sponsorId) return res.status(400).json({ message: "Which sponsor?" });
    if (signupId != null && (await storage.listShowSponsors(eventId)).some((r) => r.signupId === signupId)) return res.status(409).json({ message: "That show already has a sponsor." });
    try {
      res.json(await storage.createShowSponsor({ eventId, sponsorId, signupId, readLine: String(req.body?.readLine ?? "").trim().slice(0, 300), referredBySignupId: req.body?.referredBySignupId ? Number(req.body.referredBySignupId) : null, referralFee: Number(req.body?.referralFee) || 0, referralPaidAt: "" }));
    } catch (err) {
      res.status(400).json({ message: (err as Error).message });
    }
  });
  app.delete("/api/admin/show-sponsors/:id", requireAdmin, async (req, res) => {
    await storage.deleteShowSponsor(Number(req.params.id));
    res.json({ ok: true });
  });

  // ---- Sponsor leads: the people Riccoh is going to write to ----------------
  const LEAD_FIELDS = ["name", "company", "title", "linkedin", "email", "phone", "notes", "owner"] as const;
  const LEAD_STATUSES = new Set(["new", "contacted", "in_talks", "sponsor", "passed"]);
  app.get("/api/admin/sponsor-leads", requireAdmin, async (req, res) => {
    noStore(res);
    const eventId = Number(req.query.eventId) || (await storage.getFeaturedEvent()).id;
    res.json(await storage.listSponsorLeads(eventId));
  });
  app.post("/api/admin/sponsor-leads", requireAdmin, async (req, res) => {
    const eventId = Number(req.body?.eventId) || (await storage.getFeaturedEvent()).id;
    const row: Record<string, string> = {};
    for (const f of LEAD_FIELDS) row[f] = String(req.body?.[f] ?? "").trim().slice(0, f === "notes" ? 2000 : 300);
    if (!row.name && !row.email && !row.linkedin) return res.status(400).json({ message: "A lead needs a name, an email or a LinkedIn link." });
    const status = LEAD_STATUSES.has(String(req.body?.status)) ? String(req.body.status) : "new";
    res.json(await storage.createSponsorLead({ eventId, name: row.name, company: row.company, title: row.title, linkedin: row.linkedin, email: row.email, phone: row.phone, notes: row.notes, owner: row.owner || "Riccoh", status }));
  });
  app.patch("/api/admin/sponsor-leads/:id", requireAdmin, async (req, res) => {
    const patch: Record<string, string> = {};
    for (const f of LEAD_FIELDS) if (req.body?.[f] != null) patch[f] = String(req.body[f]).trim().slice(0, f === "notes" ? 2000 : 300);
    if (req.body?.status != null && LEAD_STATUSES.has(String(req.body.status))) patch.status = String(req.body.status);
    const updated = await storage.updateSponsorLead(Number(req.params.id), patch);
    if (!updated) return res.status(404).json({ message: "No such lead." });
    res.json(updated);
  });
  app.delete("/api/admin/sponsor-leads/:id", requireAdmin, async (req, res) => {
    await storage.deleteSponsorLead(Number(req.params.id));
    res.json({ ok: true });
  });

  // ---- View as: an admin steps into one of their own other seats -------------
  //      The owner is also a producer and a podcaster on this event, under
  //      other addresses. Rather than three browsers, the admin picks a seat
  //      and gets that seat's host session; the admin cookie is separate and
  //      stays, so the way back is a link. Admin only, and only to seats we
  //      hold a record for: the crew list and the team.
  async function viewAsSeats(): Promise<{ email: string; label: string; kind: "crew" | "team" }[]> {
    const ev = await storage.getFeaturedEvent();
    const out = new Map<string, { email: string; label: string; kind: "crew" | "team" }>();
    // Crew seats only. A host on the team is a real person's account, not
    // one of the admin's own seats.
    for (const m of await storage.listEventTeam(ev.id)) {
      const e = m.email.trim().toLowerCase();
      if (e.includes("@") && /produc|director|crew|stage/i.test(m.title)) out.set(e, { email: e, label: `${m.name} · ${m.title}`, kind: "team" });
    }
    const listed = ((await storage.getSetting("studio_crew_emails")) ?? "").split(/[,\s]+/).map((e) => e.trim().toLowerCase()).filter((e) => e.includes("@"));
    const signups = await storage.listSignups(ev.id);
    for (const e of listed) {
      if (out.has(e)) continue;
      const sg = signups.find((x) => x.email.trim().toLowerCase() === e && x.status !== "cancelled");
      // A test seat may have no live booking; its profile still names it.
      const prof = sg ? null : (await storage.listAllProfiles()).find((p) => p.email.trim().toLowerCase() === e);
      const name = sg?.podcastName.trim() || prof?.podcastName.trim() || "";
      out.set(e, { email: e, label: name ? `${name} · Podcaster` : `${e} · Crew`, kind: "crew" });
    }
    // Pōstify's test accounts (POST_TESTERS) and the paying ones we test with
    // (POST_VIEW_AS: Riccoh's Devil Dawg, since 25 Sep a normal podcaster with
    // one free episode then tokens), so the admin can see and buy as them.
    const profiles = await storage.listAllProfiles();
    const paying = (process.env.POST_VIEW_AS || "riccoh.player@drphil.tv").split(",").map((e) => e.trim().toLowerCase()).filter((e) => e.includes("@"));
    for (const e of [...Array.from(postTesters()), ...paying]) {
      if (out.has(e)) continue;
      const prof = profiles.find((p) => p.email.trim().toLowerCase() === e);
      const name = prof?.podcastName.trim() || prof?.hostName.trim() || e;
      out.set(e, { email: e, label: `${name} · ${postTesters().has(e) ? "Pōstify tester" : "Pōstify, paying"}`, kind: "crew" });
    }
    // Our own rehearsal account (studio 13, no profile, no SmartLink): always a seat, so testing the studio never needs
    // the crew list edited by hand (Andrew, 22 Nov: "Yes, use studio 13" … "can you take over").
    if (!out.has(STUDIO_TEST_SEAT)) out.set(STUDIO_TEST_SEAT, { email: STUDIO_TEST_SEAT, label: "Studio Test (internal) · Rehearsals", kind: "crew" });
    // Customers the owner has chosen to be able to step into, to help them (setting viewas:extra, comma separated; Frank Zaccari, 17 Nov 2026,
    // for his onboarding). Each step in is written to viewas:log.
    for (const e of ((await storage.getSetting("viewas:extra")) ?? "").split(/[,\s]+/).map((x) => x.trim().toLowerCase()).filter((x) => x.includes("@"))) {
      if (out.has(e)) continue;
      const prof = profiles.find((p) => p.email.trim().toLowerCase() === e);
      out.set(e, { email: e, label: `${prof?.podcastName.trim() || prof?.hostName.trim() || e} · Customer (support)`, kind: "crew" });
    }
    return Array.from(out.values());
  }

  /**
   * The admin's own podcaster account, so View as always has a way back. A
   * seat replaces the host sign-in, and without this the only road home was a
   * fresh emailed code, which read as "keep me signed in" not working.
   */
  const homeKey = (req: Request) => `view_as_home:${(getAdminEmail(req) ?? "").trim().toLowerCase()}`;
  async function seatsFor(req: Request) {
    const seats = await viewAsSeats();
    const home = ((await storage.getSetting(homeKey(req))) ?? "").trim().toLowerCase();
    if (home && !seats.some((x) => x.email === home)) {
      const prof = (await storage.listAllProfiles()).find((p) => p.email.trim().toLowerCase() === home);
      const name = prof?.podcastName.trim() || prof?.hostName.trim() || "Your own account";
      seats.unshift({ email: home, label: `${name} · You`, kind: "crew" });
    }
    return seats;
  }

  app.get("/api/admin/view-as", requireAdmin, async (req, res) => {
    noStore(res);
    res.json(await seatsFor(req));
  });

  /** Find any podcaster to step into: by name, show or email. */
  app.get("/api/admin/view-as/search", requireAdmin, async (req, res) => {
    noStore(res);
    const q = String(req.query.q ?? "").trim().toLowerCase();
    if (q.length < 2) return res.json([]);
    const out = (await storage.listAllProfiles())
      .filter((p) => `${p.hostName} ${p.podcastName} ${p.email}`.toLowerCase().includes(q))
      .slice(0, 12)
      .map((p) => ({ email: p.email.trim().toLowerCase(), name: p.hostName.trim() || p.podcastName.trim() || p.email, show: p.podcastName.trim() }));
    res.json(out);
  });

  app.post("/api/admin/view-as", requireAdmin, async (req, res) => {
    const email = String(req.body?.email ?? "").trim().toLowerCase();
    const seats = await seatsFor(req);
    // Any podcaster with an account (17 Nov 2026): the admin steps into whoever they are helping, no list to maintain. Each step is logged below.
    const seat = seats.find((x) => x.email === email) ?? ((await storage.getProfileByEmail(email)) ? { email } : undefined);
    if (!seat) return res.status(400).json({ message: "We don't have an account for that email." });
    // Leaving your own account for a seat: remember it, so it's a seat too.
    const current = (getSessionEmail(req) ?? "").trim().toLowerCase();
    if (current && current !== email && !seats.some((x) => x.email === current)) await storage.setSetting(homeKey(req), current);
    // The admin is already signed in for thirty days; viewing as someone else
    // must not quietly swap that for a twelve-hour cookie that dies with the
    // browser, which is what sent them back for a code every morning.
    setSessionCookie(res, email, true);
    console.log(`Admin ${getAdminEmail(req)} viewing as ${email}`);
    try {
      const log = JSON.parse((await storage.getSetting("viewas:log")) || "[]") as unknown[];
      log.unshift({ at: new Date().toISOString(), admin: getAdminEmail(req), as: email });
      await storage.setSetting("viewas:log", JSON.stringify(log.slice(0, 200)));
    } catch { /* the log is a convenience */ }
    res.json({ ok: true, to: "/host/dashboard" });
  });

  // ---- Crew: the dashboard for someone on the team rather than the lineup ----
  app.get("/api/host/crew", requireHostSession, async (req, res) => {
    noStore(res);
    const email = ((req as any).hostEmail as string).trim().toLowerCase();
    // Every event they are crew on — a producer can be on more than one —
    // and the one they are looking at, asked for or the featured one.
    const all = (await storage.listEvents()).filter((e) => e.visible !== false);
    const mine: typeof all = [];
    for (const e of all) if (await isCrew(req, e.id)) mine.push(e);
    if (mine.length === 0) return res.json({ isCrew: false, member: null, event: null, events: [], studioId: null });
    const featured = await storage.getFeaturedEvent();
    const asked = Number(req.query.eventId) || 0;
    // Over is over (8 Oct: the crew still got "The day: Today" two days after the Marathon): an event
    // that ended more than half a day ago isn't crew work any more, and the dashboard is their own again.
    const over = (e: (typeof all)[number]) => Date.parse(e.startAtUtc) + (e.durationHours + 12) * 3600_000 < Date.now();
    const ahead = mine.filter((e) => !over(e));
    const ev = mine.find((e) => e.id === asked) ?? ahead.find((e) => e.id === featured.id) ?? ahead[0] ?? mine.find((e) => e.id === featured.id) ?? mine[0];
    const member = (await storage.listEventTeam(ev.id)).find((m) => m.email.trim().toLowerCase() === email) ?? null;
    const studio = (await storage.listStudios(ev.id))[0];
    res.json({
      isCrew: true,
      over: over(ev),
      member: member ? { id: member.id, name: member.name, title: member.title, photoUrl: member.photoUrl, email: member.email } : null,
      event: { id: ev.id, name: ev.name, startAtUtc: ev.startAtUtc, slotMinutes: ev.slotMinutes, durationHours: ev.durationHours, slug: ev.slug },
      events: mine.map((e) => ({ id: e.id, name: e.name, startAtUtc: e.startAtUtc })),
      studioId: studio?.id ?? null,
    });
  });

  /** A crew member's own row on the team, made on first save if the list let them in without one. */
  async function crewMemberFor(req: Request, eventId: number, email: string) {
    if (!(await isCrew(req, eventId))) return null;
    const found = (await storage.listEventTeam(eventId)).find((m) => m.email.trim().toLowerCase() === email);
    return found ?? (await storage.addTeamMember(eventId, { name: email.split("@")[0], title: "Crew", email, photoUrl: "" }));
  }

  app.put("/api/host/crew", requireHostSession, async (req, res) => {
    const email = ((req as any).hostEmail as string).trim().toLowerCase();
    const ev = (Number(req.body?.eventId) ? await storage.getEventById(Number(req.body.eventId)) : null) ?? (await storage.getFeaturedEvent());
    const member = await crewMemberFor(req, ev.id, email);
    if (!member) return res.status(403).json({ message: "Only the crew can do that." });
    const photoUrl = String(req.body?.photoUrl ?? "").trim().slice(0, 600);
    if (photoUrl) {
      // A picture by link — a Google profile image, say. https only, and
      // it has to be an image when fetched, so a pasted page URL is refused.
      if (!/^https:\/\//.test(photoUrl)) return res.status(400).json({ message: "The link has to start with https://" });
      try {
        const head = await fetch(photoUrl, { method: "GET", headers: { Range: "bytes=0-0" } });
        const type = head.headers.get("content-type") ?? "";
        if (!head.ok || !type.startsWith("image/")) return res.status(400).json({ message: "That link isn't an image." });
      } catch {
        return res.status(400).json({ message: "Couldn't reach that link." });
      }
      res.json(await storage.updateTeamMember(member.id, { photoUrl }));
      return;
    }
    const name = String(req.body?.name ?? "").trim().slice(0, 80);
    const title = String(req.body?.title ?? "").trim().slice(0, 80);
    if (!name) return res.status(400).json({ message: "Give us a name." });
    const updated = await storage.updateTeamMember(member.id, { name, title: title || member.title });
    res.json(updated);
  });

  app.post("/api/host/crew/photo", requireHostSession, (req, res, next) => {
    upload.single("photo")(req, res, (err) => {
      if (err) { res.status(400).json({ message: err.message }); return; }
      next();
    });
  }, async (req, res) => {
    const email = ((req as any).hostEmail as string).trim().toLowerCase();
    const ev = (Number(req.query.eventId) ? await storage.getEventById(Number(req.query.eventId)) : null) ?? (await storage.getFeaturedEvent());
    const member = await crewMemberFor(req, ev.id, email);
    if (!member) return res.status(403).json({ message: "Only the crew can do that." });
    if (!req.file) return res.status(400).json({ message: "No file uploaded" });
    const photoUrl = await uploadPhoto(`team/${Date.now()}-${member.id}.jpg`, req.file.buffer);
    res.json(await storage.updateTeamMember(member.id, { photoUrl }));
  });

  app.post("/api/admin/events/:id/team/:memberId/invite", requireAdmin, async (req, res) => {
    const member = (await storage.listEventTeam(Number(req.params.id))).find((m) => m.id === Number(req.params.memberId));
    if (!member) return res.status(404).json({ message: "Team member not found" });
    if (!member.email.trim()) return res.status(400).json({ message: "Add an email to the card first." });
    const id = await sendCrewInvite(Number(req.params.id), member);
    if (!id) return res.status(502).json({ message: "The mail provider didn't accept it." });
    res.json({ ok: true, id });
  });

  app.post("/api/admin/events/:id/team", requireAdmin, async (req, res) => {
    const { name, title, email, photoUrl } = req.body as { name: string; title: string; email?: string; photoUrl?: string };
    if (!name?.trim() || !title?.trim()) return res.status(400).json({ error: "name and title required" });
    const member = await storage.addTeamMember(Number(req.params.id), { name: name.trim(), title: title.trim(), email: email?.trim() ?? "", photoUrl: photoUrl?.trim() ?? "" });
    // Added with an address: they hear how to get in, straight away.
    if (member.email.trim()) sendCrewInvite(Number(req.params.id), member).catch((err) => console.error("Crew invite failed:", err));
    res.json(member);
  });

  // Dedicated photo-upload endpoint for team members (POST so adminUpload() works)
  app.post("/api/admin/events/:id/team/:memberId/photo", requireAdmin, (req, res, next) => {
    upload.single("photo")(req, res, (err) => {
      if (err) { res.status(400).json({ message: err.message }); return; }
      next();
    });
  }, async (req, res) => {
    const id = Number(req.params.memberId);
    if (!req.file) return res.status(400).json({ error: "No file uploaded" });
    const filename = `team/${Date.now()}-${id}.jpg`;
    const photoUrl = await uploadPhoto(filename, req.file.buffer);
    const member = await storage.updateTeamMember(id, { photoUrl });
    if (!member) return res.status(404).json({ error: "Team member not found" });
    res.json(member);
  });

  app.put("/api/admin/events/:id/team/:memberId", requireAdmin, (req, res, next) => {
    upload.single("photo")(req, res, (err) => {
      if (err) { res.status(400).json({ message: err.message }); return; }
      next();
    });
  }, async (req, res) => {
    const id = Number(req.params.memberId);
    const { name, title, email } = req.body as { name?: string; title?: string; email?: string };
    let photoUrl: string | undefined;
    if (req.file) {
      const filename = `team/${Date.now()}-${id}.jpg`;
      photoUrl = await uploadPhoto(filename, req.file.buffer);
    }
    const member = await storage.updateTeamMember(id, {
      name: name?.trim(),
      title: title?.trim(),
      email: email?.trim(),
      photoUrl,
    });
    if (!member) return res.status(404).json({ error: "Team member not found" });
    res.json(member);
  });

  app.delete("/api/admin/events/:id/team/:memberId", requireAdmin, async (req, res) => {
    await storage.deleteTeamMember(Number(req.params.memberId));
    res.json({ ok: true });
  });

  // ---- Host: CSV export of their own contacts ---------------------------------
  app.get("/api/host/export.csv", requireHostSession, async (req, res) => {
    const email = (req as any).hostEmail as string;
    const [signupRows, reminderRows] = await Promise.all([storage.listSignups(), storage.listReminders()]);
    const mySignupIds = new Set(
      signupRows.filter((s) => s.email.trim().toLowerCase() === email).map((s) => s.id),
    );
    const escape = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const lines = ["name,email,phone,created_at"];
    for (const r of reminderRows) {
      if (!mySignupIds.has(r.signupId)) continue;
      lines.push([r.name, r.email, r.phone, r.createdAt].map(escape).join(","));
    }
    res.setHeader("Content-Type", "text/csv");
    res.setHeader("Content-Disposition", "attachment; filename=my-militaryvoice-contacts.csv");
    res.send(lines.join("\n"));
  });
}

/** A transcript kept from an earlier run, as the worker's lines. */
function storedTranscript(raw: string): { speaker: string; text: string; startSec: number; endSec: number }[] {
  try {
    const rows = raw ? (JSON.parse(raw) as [number, number, string, string][]) : [];
    return rows.map(([startSec, endSec, speaker, text]) => ({ startSec, endSec, speaker, text }));
  } catch {
    return [];
  }
}
