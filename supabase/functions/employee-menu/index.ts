// Employee cooking page (spec §10 v1): the share token in the URL is the
// credential. Index = card per assigned meal; ?r=<recipeId> = detail view
// with cover, ingredients and steps. Styled like the app ("Cooking
// editorial" v2). Served through the mealy-menu Cloudflare Worker because
// *.supabase.co refuses to render unauthenticated HTML.
import { createClient } from 'npm:@supabase/supabase-js@2';

// Chrome strings per link language (persons.link_language, migration 0022).
// Recipe content itself comes from recipe_translations with original fallback.
const L10N = {
  en: {
    days: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'],
    slots: { lunch: 'Lunch', dinner: 'Dinner' } as Record<string, string>,
    weekOf: 'Week of',
    servings: 'servings',
    prep: 'prep',
    cook: 'cook',
    min: 'min',
    ingredients: 'Ingredients',
    originalSource: 'Original source',
    steps: 'Steps',
    tips: 'Tips',
    step: 'Step',
    mealsToCook: 'Meals to cook',
    forName: 'For',
    noMeals: 'No meals assigned right now — check back later.',
    moreInstructions: 'More instructions',
    onlyPart: 'Only this part:',
    allMeals: '‹ All meals',
    notFoundTitle: 'Not found',
    linkNotValid: 'Link not valid',
    checkLink: 'Check the link you received.',
    meal: 'Meal',
    awayNotice: 'The family is away from {from} to {to}. No cooking those days.',
  },
  es: {
    days: ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'],
    slots: { lunch: 'Comida', dinner: 'Cena' } as Record<string, string>,
    weekOf: 'Semana del',
    servings: 'raciones',
    prep: 'preparación',
    cook: 'cocción',
    min: 'min',
    ingredients: 'Ingredientes',
    originalSource: 'Fuente original',
    steps: 'Pasos',
    tips: 'Consejos',
    step: 'Paso',
    mealsToCook: 'Comidas para cocinar',
    forName: 'Para',
    noMeals: 'No hay comidas asignadas ahora mismo. Vuelve a mirar más tarde.',
    moreInstructions: 'Más instrucciones',
    onlyPart: 'Solo esta parte:',
    allMeals: '‹ Todas las comidas',
    notFoundTitle: 'No encontrado',
    linkNotValid: 'Enlace no válido',
    checkLink: 'Revisa el enlace que recibiste.',
    meal: 'Comida',
    awayNotice: 'La familia está de viaje del {from} al {to}. No hay que cocinar esos días.',
  },
  fr: {
    days: ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi', 'Dimanche'],
    slots: { lunch: 'Déjeuner', dinner: 'Dîner' } as Record<string, string>,
    weekOf: 'Semaine du',
    servings: 'portions',
    prep: 'préparation',
    cook: 'cuisson',
    min: 'min',
    ingredients: 'Ingrédients',
    originalSource: 'Source originale',
    steps: 'Étapes',
    tips: 'Astuces',
    step: 'Étape',
    mealsToCook: 'Repas à cuisiner',
    forName: 'Pour',
    noMeals: 'Aucun repas assigné pour le moment. Revenez plus tard.',
    moreInstructions: 'Instructions supplémentaires',
    onlyPart: 'Seulement cette partie :',
    allMeals: '‹ Tous les repas',
    notFoundTitle: 'Introuvable',
    linkNotValid: 'Lien non valide',
    checkLink: 'Vérifiez le lien que vous avez reçu.',
    meal: 'Repas',
    awayNotice: 'La famille est absente du {from} au {to}. Pas de cuisine ces jours-là.',
  },
  it: {
    days: ['Lunedì', 'Martedì', 'Mercoledì', 'Giovedì', 'Venerdì', 'Sabato', 'Domenica'],
    slots: { lunch: 'Pranzo', dinner: 'Cena' } as Record<string, string>,
    weekOf: 'Settimana del',
    servings: 'porzioni',
    prep: 'preparazione',
    cook: 'cottura',
    min: 'min',
    ingredients: 'Ingredienti',
    originalSource: 'Fonte originale',
    steps: 'Passaggi',
    tips: 'Consigli',
    step: 'Passaggio',
    mealsToCook: 'Pasti da cucinare',
    forName: 'Per',
    noMeals: 'Nessun pasto assegnato al momento. Ricontrolla più tardi.',
    moreInstructions: 'Altre istruzioni',
    onlyPart: 'Solo questa parte:',
    allMeals: '‹ Tutti i pasti',
    notFoundTitle: 'Non trovato',
    linkNotValid: 'Link non valido',
    checkLink: 'Controlla il link che hai ricevuto.',
    meal: 'Pasto',
    awayNotice: 'La famiglia è via dal {from} al {to}. Niente da cucinare in quei giorni.',
  },
} as const;
type LinkLocale = keyof typeof L10N;

function esc(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** Monday (UTC) of the current week as YYYY-MM-DD. */
function currentWeekStart(): string {
  const now = new Date();
  const day = (now.getUTCDay() + 6) % 7; // Monday = 0
  const monday = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - day));
  return monday.toISOString().slice(0, 10);
}

/** A YYYY-MM-DD date shifted by whole days. */
function addDays(iso: string, days: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, (m ?? 1) - 1, (d ?? 1) + days)).toISOString().slice(0, 10);
}

/** "9 de enero" in the link's language. */
function dayMonth(iso: string, lang: LinkLocale): string {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, (m ?? 1) - 1, d ?? 1)).toLocaleDateString(lang, {
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  });
}

/** "Semana del 28 de septiembre" — the one week this page covers. */
function weekLabel(weekIso: string, lang: LinkLocale, t: (typeof L10N)[LinkLocale]): string {
  const [y, m, d] = weekIso.split('-').map(Number);
  const date = new Date(Date.UTC(y, (m ?? 1) - 1, d ?? 1)).toLocaleDateString(lang, {
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  });
  return `${t.weekOf} ${date}`;
}

/** App theme tokens (lib/theme.ts) in CSS, light + dark. */
const CSS = `
:root{--bg:#FFFFFF;--card-pressed:#F5F5F4;--text:#121212;--muted:#72716D;--accent:#C7442E;--border:#E5E3DE;--saffron:#B58A2A}
@media (prefers-color-scheme:dark){:root{--bg:#121212;--card-pressed:#262626;--text:#F5F5F4;--muted:#9C9A94;--accent:#E0604A;--border:#333230;--saffron:#D9A441}}
*{box-sizing:border-box}
body{font-family:'Libre Franklin',system-ui,sans-serif;background:var(--bg);color:var(--text);max-width:640px;margin:0 auto;padding:24px 20px 64px;line-height:1.5}
h1,h2,h3{font-family:'Bitter',Georgia,serif;letter-spacing:-.3px;margin:0}
h1{font-size:26px;line-height:1.15}
h2{font-size:20px;margin:28px 0 4px}
h3{font-size:17px;font-weight:600;line-height:1.25}
a{color:inherit;text-decoration:none}
.eyebrow{font-size:12px;font-weight:600;letter-spacing:1.2px;text-transform:uppercase;color:var(--muted);margin:0 0 2px}
.muted{color:var(--muted);font-size:13px;margin:2px 0 0}
.back{display:inline-block;font-weight:600;color:var(--accent);font-size:15px;margin-bottom:16px}
.card{display:flex;gap:14px;align-items:center;padding:14px 0;border-bottom:1px solid var(--border)}
.card:active{background:var(--card-pressed)}
.thumb{width:96px;height:72px;border-radius:6px;object-fit:cover;flex:none;background:var(--card-pressed)}
.thumb.empty{display:flex;align-items:center;justify-content:center;color:var(--muted);font-size:22px}
.cover{width:100%;aspect-ratio:4/3;object-fit:cover;border-radius:8px;background:var(--card-pressed);margin:16px 0 4px}
.hairline{border:0;border-top:1px solid var(--border);margin:20px 0}
ul.ingredients{list-style:none;margin:8px 0 0;padding:0}
ul.ingredients li{padding:9px 0;border-bottom:1px solid var(--border);font-size:16px}
.step{margin:18px 0}
.step p{margin:2px 0 0;font-size:16px}
.source{margin:8px 0 0}
.source a{color:var(--accent);font-weight:600;font-size:15px;word-break:break-all}
.note{margin:6px 0 0;padding-left:10px;border-left:3px solid var(--saffron);font-style:italic;font-size:14px}
`;

// Keeps the phone's screen on while a recipe is open (she cooks from it).
// The browser drops the lock whenever the page is hidden, so re-acquire on
// the way back. Unsupported or refused (old iOS, low battery) = no-op.
const WAKE_LOCK_SCRIPT = `<script>
(function(){
if(!('wakeLock' in navigator))return;
var lock=null;
function acquire(){
if(document.visibilityState!=='visible')return;
navigator.wakeLock.request('screen').then(function(l){
lock=l;l.addEventListener('release',function(){lock=null;});
}).catch(function(){});
}
acquire();
document.addEventListener('visibilitychange',function(){if(!lock)acquire();});
})();
</script>`;

function page(title: string, body: string, lang = 'en', keepAwake = false): Response {
  const html = `<!doctype html><html lang="${lang}"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${esc(title)}</title>
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Bitter:wght@600;700&family=Libre+Franklin:wght@400;500;600&display=swap" rel="stylesheet">
<style>${CSS}</style></head><body>${body}${keepAwake ? WAKE_LOCK_SCRIPT : ''}</body></html>`;
  const headers = new Headers();
  headers.set('Content-Type', 'text/html; charset=utf-8');
  headers.set('Cache-Control', 'no-store');
  return new Response(html, { status: 200, headers });
}

interface RecipeRow {
  id: string;
  title: string;
  servings: number | null;
  prep_minutes: number | null;
  cook_minutes: number | null;
  cover_image_path: string | null;
  ingredients: { raw?: string; name?: string }[];
  steps: string[];
  /** Tips after the steps (0047); absent before that migration. */
  tips?: string[] | null;
}

Deno.serve(async (req) => {
  const url = new URL(req.url);
  const token = url.searchParams.get('token') ?? '';
  const recipeParam = url.searchParams.get('r');
  // Before the person loads we don't know their language; Spanish is this
  // page's primary audience (and the person lookup rarely fails).
  let t: (typeof L10N)[LinkLocale] = L10N.es;
  let lang: LinkLocale = 'es';
  const notFound = () =>
    page(t.notFoundTitle, `<h1>${t.linkNotValid}</h1><p class="muted">${t.checkLink}</p>`, lang);
  if (!/^[0-9a-f-]{36}$/.test(token)) return notFound();

  const admin = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
  );

  const { data: person } = await admin
    .from('persons')
    .select('id, name, household_id, is_employee, link_language')
    .eq('share_token', token)
    .maybeSingle();
  if (!person || !person.is_employee) return notFound();
  lang = (person.link_language ?? 'es') as LinkLocale;
  t = L10N[lang] ?? L10N.es;

  // Current week only — never past weeks, never future ones.
  const { data: plans } = await admin
    .from('meal_plans')
    .select('id, week_start, employee_notes')
    .eq('household_id', person.household_id)
    .eq('week_start', currentWeekStart())
    .order('week_start');
  const planList = plans ?? [];
  const week = planList[0]?.week_start ?? currentWeekStart();

  // Time away (migration 0046) touching this week. Ignored if the table
  // isn't there yet, so the page never breaks on it.
  const weekEnd = addDays(week, 6);
  const { data: awayRows } = await admin
    .from('household_time_away')
    .select('start_date, start_slot, back_date, back_slot')
    .eq('household_id', person.household_id)
    .lte('start_date', weekEnd)
    .gte('back_date', week)
    .order('start_date');
  const awayNotes = ((awayRows ?? []) as { start_date: string; back_date: string; back_slot: string }[])
    // Back home for lunch on the first day of the week: nothing away this week.
    .filter((a) => !(a.back_date === week && a.back_slot === 'lunch'))
    .map((a) => {
      // Last day away: the day back if they return for dinner, else the day before.
      const last = a.back_slot === 'dinner' ? a.back_date : addDays(a.back_date, -1);
      return t.awayNotice.replace('{from}', esc(dayMonth(a.start_date, lang))).replace('{to}', esc(dayMonth(last, lang)));
    });

  let entries: {
    meal_plan_id: string;
    day: number;
    slot: string;
    recipe_id: string | null;
    custom_title: string | null;
    instructions: string | null;
    cook_part: boolean | null;
  }[] = [];
  if (planList.length > 0) {
    const { data: entryRows } = await admin
      .from('plan_entries')
      .select('meal_plan_id, day, slot, recipe_id, custom_title, instructions, cook_part')
      .in('meal_plan_id', planList.map((p) => p.id))
      .eq('assigned_cook', 'employee');
    entries = entryRows ?? [];
  }
  entries.sort(
    (a, b) => a.day - b.day || (a.slot === b.slot ? 0 : a.slot === 'lunch' ? -1 : 1)
  );

  const recipeIds = [...new Set(entries.map((e) => e.recipe_id).filter((id): id is string => !!id))];
  const recipesById = new Map<string, RecipeRow>();
  if (recipeIds.length > 0) {
    const { data: recipeRows } = await admin
      .from('recipes')
      .select('*')
      .in('id', recipeIds);
    for (const r of (recipeRows ?? []) as RecipeRow[]) recipesById.set(r.id, r);

    // Overlay the link language's translation (fallback: original content).
    const { data: translationRows } = await admin
      .from('recipe_translations')
      .select('*')
      .in('recipe_id', recipeIds)
      .eq('locale', lang);
    for (const tr of translationRows ?? []) {
      const r = recipesById.get(tr.recipe_id as string);
      if (r) {
        r.title = tr.title as string;
        r.ingredients = tr.ingredients as RecipeRow['ingredients'];
        r.steps = tr.steps as string[];
        // Translated tips only when they line up; else the original tips stay.
        const trTips = (tr.tips ?? []) as string[];
        if (trTips.length === (r.tips ?? []).length) r.tips = trTips;
      }
    }
  }

  // Signed cover URLs, regenerated per page load (private bucket).
  const coverPaths = [
    ...new Set([...recipesById.values()].map((r) => r.cover_image_path).filter((p): p is string => !!p)),
  ];
  const coverUrl = new Map<string, string>();
  if (coverPaths.length > 0) {
    const { data: signed } = await admin.storage.from('recipe-media').createSignedUrls(coverPaths, 3600);
    for (const s of signed ?? []) {
      if (s.path && s.signedUrl && !s.error) coverUrl.set(s.path, s.signedUrl);
    }
  }

  // The family's note; "only this part" when she prepares part of the dish (0038).
  const noteHtml = (e: { instructions: string | null; cook_part: boolean | null }) =>
    `<p class="note">${e.cook_part ? `<strong>${esc(t.onlyPart)}</strong> ` : ''}${esc(e.instructions ?? '')}</p>`;
  const slotLine = (entry: { day: number; slot: string }) =>
    `${t.days[entry.day] ?? ''} · ${t.slots[entry.slot] ?? entry.slot}`;
  const metaLine = (r: RecipeRow) =>
    [
      r.servings ? `${r.servings} ${t.servings}` : null,
      r.prep_minutes ? `${t.prep} ${r.prep_minutes} ${t.min}` : null,
      r.cook_minutes ? `${t.cook} ${r.cook_minutes} ${t.min}` : null,
    ]
      .filter(Boolean)
      .join(' · ');
  const thumb = (r: RecipeRow | undefined) => {
    const src = r?.cover_image_path ? coverUrl.get(r.cover_image_path) : undefined;
    return src
      ? `<img class="thumb" src="${esc(src)}" alt="">`
      : '<div class="thumb empty">🍽</div>';
  };

  // ---- Detail view -------------------------------------------------------
  if (recipeParam && recipesById.has(recipeParam)) {
    const recipe = recipesById.get(recipeParam)!;
    const occurrences = entries.filter((e) => e.recipe_id === recipe.id);
    const cover = recipe.cover_image_path ? coverUrl.get(recipe.cover_image_path) : undefined;

    let body = `<a class="back" href="?token=${esc(token)}">${t.allMeals}</a>`;
    if (cover) body += `<img class="cover" src="${esc(cover)}" alt="">`;
    body += `<h1>${esc(recipe.title)}</h1>`;
    const meta = metaLine(recipe);
    if (meta) body += `<p class="muted">${esc(meta)}</p>`;
    for (const occ of occurrences) {
      body += `<p class="eyebrow" style="margin-top:8px">${esc(slotLine(occ))}</p>`;
      // The family's note for this meal ("veggies first").
      if (occ.instructions) body += noteHtml(occ);
    }
    // Original source link, same section as the app's recipe page.
    const { data: sourceRows } = await admin
      .from('recipe_sources')
      .select('url')
      .eq('recipe_id', recipe.id)
      .not('url', 'is', null)
      .order('captured_at')
      .limit(1);
    const sourceUrl = sourceRows?.[0]?.url as string | undefined;
    if (sourceUrl && /^https?:\/\//i.test(sourceUrl)) {
      body += `<h2>${t.originalSource}</h2><p class="source"><a href="${esc(sourceUrl)}" target="_blank" rel="noopener">${esc(sourceUrl)}</a></p>`;
    }
    const ingredients = (recipe.ingredients ?? []).map((i) => i.raw || i.name || '').filter(Boolean);
    if (ingredients.length > 0) {
      body += `<h2>${t.ingredients}</h2><ul class="ingredients">${ingredients
        .map((i) => `<li>${esc(i)}</li>`)
        .join('')}</ul>`;
    }
    if ((recipe.steps ?? []).length > 0) {
      body += `<h2>${t.steps}</h2>`;
      body += recipe.steps
        .map(
          (s, i) =>
            `<div class="step"><p class="eyebrow">${t.step} ${i + 1}</p><p>${esc(s)}</p></div>`
        )
        .join('');
    }
    const tips = (recipe.tips ?? []).map((tip) => String(tip).trim()).filter(Boolean);
    if (tips.length > 0) {
      body += `<h2>${t.tips}</h2><ul class="ingredients">${tips
        .map((tip) => `<li>${esc(tip)}</li>`)
        .join('')}</ul>`;
    }
    return page(recipe.title, body, lang, true);
  }

  // ---- Index: one card per assigned meal --------------------------------
  let body = `<h1>${t.mealsToCook}</h1><p class="muted">${t.forName} ${esc(
    person.name
  )} · ${esc(weekLabel(week, lang, t))}</p>`;
  for (const note of awayNotes) body += `<p class="note">${note}</p>`;
  if (entries.length === 0) {
    body += `<hr class="hairline"><p>${t.noMeals}</p>`;
  }

  for (const entry of entries) {
    const recipe = entry.recipe_id ? recipesById.get(entry.recipe_id) : undefined;
    const inner = `${thumb(recipe)}<div><p class="eyebrow">${esc(
      `${t.days[entry.day] ?? ''} · ${t.slots[entry.slot] ?? entry.slot}`
    )}</p><h3>${esc(recipe?.title ?? entry.custom_title ?? t.meal)}</h3>${
      recipe && metaLine(recipe) ? `<p class="muted">${esc(metaLine(recipe))}</p>` : ''
    }${entry.instructions ? noteHtml(entry) : ''}</div>`;
    body += recipe
      ? `<a class="card" href="?token=${esc(token)}&r=${esc(recipe.id)}">${inner}</a>`
      : `<div class="card">${inner}</div>`;
  }

  // Extra checklist items written by the family for this week.
  const notes = planList.flatMap((p) =>
    Array.isArray((p as { employee_notes?: unknown }).employee_notes)
      ? ((p as { employee_notes: unknown[] }).employee_notes as string[])
      : []
  );
  if (notes.length > 0) {
    body += `<h2>${t.moreInstructions}</h2><ul class="ingredients">${notes
      .map((n) => `<li>${esc(String(n))}</li>`)
      .join('')}</ul>`;
  }

  return page(`${t.mealsToCook} — ${person.name}`, body, lang);
});
