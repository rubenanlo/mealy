import { Ionicons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { DuplicateSheet } from '@/components/duplicate-sheet';
import { Body, Button, Eyebrow, Field, Muted, Title } from '@/components/ui';
import { useHousehold } from '@/lib/auth';
import {
  canChooseSaveAs,
  createCaptureJob,
  createMediaCaptureJob,
  type SaveAs,
} from '@/lib/capture-jobs';
import { findDuplicate, type DuplicateMatch } from '@/lib/duplicates';
import { loadDuplicateLibrary } from '@/lib/duplicates-data';
import { fmt, useI18n } from '@/lib/i18n';
import { backOr } from '@/lib/nav';
import { createBlankRecipe } from '@/lib/recipes';
import { supabase } from '@/lib/supabase';
import { controlHeight, fonts, fontSize, radius, screenPadding, useTheme } from '@/lib/theme';
import {
  captureFromImages,
  captureFromPdf,
  captureFromText,
  captureFromUrl,
  detectCaptureKind,
  extractCaptureUrl,
  type CaptureOutcome,
  type MediaAsset,
} from '@/lib/worker';

export default function CaptureScreen() {
  const { colors } = useTheme();
  const { d } = useI18n();
  const router = useRouter();
  const membership = useHousehold();
  // When opened from the planner: seed the manual title and remember the slot
  // to drop the finished recipe into (see recipe/[id] assign params).
  const { seedTitle, assignDay, assignSlot, assignWeek } = useLocalSearchParams<{
    seedTitle?: string;
    assignDay?: string;
    assignSlot?: string;
    assignWeek?: string;
  }>();
  const [input, setInput] = useState('');
  // "Save it as" for links; each visit to this screen starts on auto.
  const [saveAs, setSaveAs] = useState<SaveAs>('auto');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [needsPaste, setNeedsPaste] = useState(false);
  // Clipboard hand-off: copy a link in Instagram/Safari/Photos, open Mealy,
  // one tap pastes it. hasUrlAsync never triggers the iOS paste prompt —
  // that only appears when the user actually taps the button.
  const [clipboardHasUrl, setClipboardHasUrl] = useState(false);
  // Link already in the library: ask before importing a second copy.
  const [duplicate, setDuplicate] = useState<{
    match: DuplicateMatch;
    coverPath: string | null;
    url: string;
    proceed: () => void;
  } | null>(null);

  useEffect(() => {
    Clipboard.hasUrlAsync()
      .then(setClipboardHasUrl)
      .catch(() => {});
  }, []);

  const pasteFromClipboard = async () => {
    try {
      const url = await Clipboard.getUrlAsync();
      if (url) setInput(url);
      else {
        const text = await Clipboard.getStringAsync();
        if (text) setInput(text);
      }
    } catch {
      // Paste denied or clipboard empty — nothing to do.
    }
  };

  type Ctx = { householdId: string; userId: string };

  /** Slot context forwarded to the recipe page so it can auto-assign on finish. */
  const assignParams = () => {
    const p: Record<string, string> = {};
    if (assignWeek) p.assignWeek = assignWeek;
    if (assignDay != null) p.assignDay = assignDay;
    if (assignSlot) p.assignSlot = assignSlot;
    return p;
  };

  const finish = (outcome: CaptureOutcome) => {
    if (outcome.recipeId) {
      router.replace({
        pathname: '/recipe/[id]',
        params: { id: outcome.recipeId, ...assignParams() },
      });
    } else {
      setNeedsPaste(true);
    }
  };

  const createManual = async () => {
    setBusy(true);
    setError(null);
    try {
      const { data } = await supabase.auth.getSession();
      const id = await createBlankRecipe({
        householdId: membership.householdId,
        userId: data.session?.user.id,
        title: seedTitle,
      });
      router.replace({
        pathname: '/recipe/[id]',
        params: { id, isNew: '1', ...assignParams() },
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : d.capture.createError);
      setBusy(false);
    }
  };

  const run = async (fn: (ctx: Ctx) => Promise<CaptureOutcome>) => {
    setBusy(true);
    setError(null);
    setNeedsPaste(false);
    try {
      const { data } = await supabase.auth.getSession();
      const userId = data.session?.user.id;
      if (!userId) throw new Error(d.capture.sessionExpired);
      finish(await fn({ householdId: membership.householdId, userId }));
    } catch (e) {
      setError(e instanceof Error ? e.message : d.capture.importError);
    } finally {
      setBusy(false);
    }
  };

  /**
   * All automatic captures import in the background (capture_jobs): the
   * sheet closes immediately and the library shows the progress. The planner
   * flow keeps the synchronous path throughout — it needs the finished
   * recipe to fill its slot.
   */
  const capturePasted = () => {
    void checkLinkThen(capturePastedNow);
  };

  /**
   * Same link or reel already saved? Show the "You already saved this" sheet
   * instead of importing. Best effort: if the check fails, import as usual.
   */
  const checkLinkThen = async (proceed: () => void) => {
    // An article never collides with a saved recipe, so no duplicate check.
    if (detectCaptureKind(input) === 'text' || (!assigning && saveAs === 'article')) {
      proceed();
      return;
    }
    const url = extractCaptureUrl(input) ?? input.trim();
    setBusy(true);
    setError(null);
    try {
      const library = await loadDuplicateLibrary(membership.householdId);
      const match = findDuplicate({ url }, library);
      if (match) {
        const hit = library.find((r) => r.id === match.recipeId);
        setDuplicate({ match, coverPath: hit?.cover_image_path ?? null, url, proceed });
        setBusy(false);
        return;
      }
    } catch {
      // The duplicate check never blocks an import.
    }
    setBusy(false);
    proceed();
  };

  const capturePastedNow = () => {
    if (assigning) {
      const kind = detectCaptureKind(input);
      void run((ctx) =>
        kind === 'text' ? captureFromText(input, ctx) : captureFromUrl(input, ctx)
      );
      return;
    }
    void queueCapture();
  };

  /** Shared background-queue wrapper: close the sheet once the job exists. */
  const queue = async (create: (ctx: Ctx) => Promise<string>) => {
    setBusy(true);
    setError(null);
    setNeedsPaste(false);
    try {
      const { data } = await supabase.auth.getSession();
      const userId = data.session?.user.id;
      if (!userId) throw new Error(d.capture.sessionExpired);
      await create({ householdId: membership.householdId, userId });
      backOr('/(tabs)/library');
    } catch (e) {
      setError(e instanceof Error ? e.message : d.capture.importError);
      setBusy(false);
    }
  };

  const queueCapture = () =>
    queue((ctx) => createCaptureJob(input, ctx, canChooseSaveAs(input) ? saveAs : 'auto'));

  /** Planner flow (fill a specific slot) needs the finished recipe now. */
  const assigning = Boolean(assignWeek || assignDay != null || assignSlot);

  const pickPhotos = async () => {
    const picked = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: 'images',
      allowsMultipleSelection: true,
      quality: 0.9,
    });
    if (picked.canceled || picked.assets.length === 0) return;
    const assets: MediaAsset[] = picked.assets.map((a) => ({
      uri: a.uri,
      mimeType: a.mimeType ?? 'image/jpeg',
      fileName: a.fileName ?? null,
    }));
    if (assigning) {
      void run((ctx) => captureFromImages(assets, ctx));
      return;
    }
    void queue((ctx) =>
      createMediaCaptureJob('images', assets, `${d.capture.photos} (${assets.length})`, ctx)
    );
  };

  const pickPdf = async () => {
    const picked = await DocumentPicker.getDocumentAsync({
      type: 'application/pdf',
      copyToCacheDirectory: true,
    });
    if (picked.canceled || picked.assets.length === 0) return;
    const asset = picked.assets[0];
    const media: MediaAsset = {
      uri: asset.uri,
      mimeType: asset.mimeType ?? 'application/pdf',
      fileName: asset.name,
    };
    if (assigning) {
      void run((ctx) => captureFromPdf(media, ctx));
      return;
    }
    void queue((ctx) => createMediaCaptureJob('pdf', [media], asset.name ?? d.capture.pdf, ctx));
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }} edges={['bottom']}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={{ flex: 1 }}
      >
        <ScrollView
          contentContainerStyle={{ padding: screenPadding, gap: 16 }}
          keyboardShouldPersistTaps="handled"
        >
          <Title>{d.capture.title}</Title>
          {seedTitle ? <Muted>{fmt(d.capture.creating, { title: seedTitle })}</Muted> : null}

          {/* Section 1 — type everything in yourself on a blank recipe page. */}
          <Eyebrow style={{ marginTop: 4 }}>{d.capture.manualSection}</Eyebrow>
          <Muted>{d.capture.manualHint}</Muted>
          <Button label={d.capture.createManual} onPress={() => void createManual()} loading={busy} />

          {/* Section 2 — let the worker extract from a link, text, photos or a PDF. */}
          <Eyebrow style={{ marginTop: 16 }}>{d.capture.autoSection}</Eyebrow>
          <Muted>{d.capture.autoHint}</Muted>
          <Field
            value={input}
            onChangeText={setInput}
            placeholder={d.capture.pastePlaceholder}
            multiline
            style={{ minHeight: 140, textAlignVertical: 'top' }}
            autoCapitalize="none"
          />
          {clipboardHasUrl && input.trim().length === 0 ? (
            <Button
              label={d.capture.pasteFromClipboard}
              kind="secondary"
              onPress={() => void pasteFromClipboard()}
            />
          ) : null}
          {!assigning && canChooseSaveAs(input) ? (
            <SaveAsChoice value={saveAs} onChange={setSaveAs} />
          ) : null}
          {needsPaste ? (
            <Body style={{ color: colors.danger }}>{d.capture.fetchFailed}</Body>
          ) : null}
          {error ? <Body style={{ color: colors.danger }}>{error}</Body> : null}
          <Button
            label={d.capture.captureButton}
            onPress={capturePasted}
            loading={busy}
            disabled={input.trim().length === 0}
          />
          <View style={{ flexDirection: 'row', gap: 12 }}>
            {(
              [
                [d.capture.photos, 'images-outline', () => void pickPhotos(), d.capture.importPhotos],
                [d.capture.pdf, 'document-outline', () => void pickPdf(), d.capture.importPdf],
              ] as const
            ).map(([label, icon, onPress, a11y]) => (
              <Pressable
                key={label}
                accessibilityRole="button"
                accessibilityLabel={a11y}
                onPress={onPress}
                disabled={busy}
                style={({ pressed }) => ({
                  flex: 1,
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 8,
                  minHeight: controlHeight,
                  borderRadius: radius.control,
                  borderWidth: 1,
                  borderColor: colors.text,
                  backgroundColor: pressed ? colors.cardPressed : 'transparent',
                  opacity: busy ? 0.45 : 1,
                })}
              >
                <Ionicons name={icon} size={20} color={colors.text} />
                <Text style={{ color: colors.text, fontSize: fontSize.base, fontFamily: fonts.uiSemi }}>
                  {label}
                </Text>
              </Pressable>
            ))}
          </View>
          {busy ? <Muted>{d.capture.analyzing}</Muted> : null}
          <Button label={d.common.cancel} kind="secondary" onPress={() => backOr('/(tabs)/library')} disabled={busy} />
        </ScrollView>
        <DuplicateSheet
          visible={duplicate != null}
          match={duplicate?.match ?? null}
          coverPath={duplicate?.coverPath}
          sourceUrl={duplicate?.url}
          onClose={() => setDuplicate(null)}
          onOpenMine={() => {
            const id = duplicate?.match.recipeId;
            setDuplicate(null);
            if (id) router.replace({ pathname: '/recipe/[id]', params: { id, ...assignParams() } });
          }}
          onImportAnyway={() => {
            const proceed = duplicate?.proceed;
            setDuplicate(null);
            proceed?.();
          }}
        />
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

/** "Save it as": Let Mealy decide / Recipe / Article (links only). */
function SaveAsChoice({ value, onChange }: { value: SaveAs; onChange: (v: SaveAs) => void }) {
  const { colors } = useTheme();
  const { d } = useI18n();
  const options: { key: SaveAs; label: string }[] = [
    { key: 'auto', label: d.capture.saveAsAuto },
    { key: 'recipe', label: d.capture.saveAsRecipe },
    { key: 'article', label: d.capture.saveAsArticle },
  ];
  const hint =
    value === 'article'
      ? d.capture.saveAsHintArticle
      : value === 'recipe'
        ? d.capture.saveAsHintRecipe
        : d.capture.saveAsHintAuto;
  return (
    <View style={{ gap: 8 }}>
      <Eyebrow>{d.capture.saveAsLabel}</Eyebrow>
      <View
        accessibilityRole="radiogroup"
        accessibilityLabel={d.capture.saveAsLabel}
        style={{
          flexDirection: 'row',
          backgroundColor: colors.bgGrouped,
          borderRadius: radius.card,
          padding: 3,
        }}
      >
        {options.map((o) => {
          const on = value === o.key;
          return (
            <Pressable
              key={o.key}
              accessibilityRole="radio"
              accessibilityState={{ selected: on }}
              onPress={() => onChange(o.key)}
              style={{
                flex: 1,
                minHeight: 40,
                borderRadius: radius.control,
                backgroundColor: on ? colors.card : 'transparent',
                alignItems: 'center',
                justifyContent: 'center',
                paddingHorizontal: 4,
              }}
            >
              <Text
                numberOfLines={1}
                adjustsFontSizeToFit
                style={{
                  color: on ? colors.text : colors.textMuted,
                  fontSize: fontSize.meta,
                  fontFamily: on ? fonts.uiSemi : fonts.uiMedium,
                }}
              >
                {o.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
      <Muted>{hint}</Muted>
    </View>
  );
}
