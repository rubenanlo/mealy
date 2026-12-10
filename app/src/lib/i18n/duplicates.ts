// Strings for the duplicate-recipe safeguard ("this looks like one you have").

const en = {
  reasonLink: 'Same link',
  reasonReel: 'Same Instagram reel',
  reasonTitle: 'Same title as one you have',
  reasonIngredients: '{shared} of {total} ingredients the same',
  alreadySavedTitle: 'You already saved this',
  alreadySavedBody: 'Mealy won’t import it again, so you don’t end up with two copies.',
  openMine: 'Open my recipe',
  importAnyway: 'Import a second copy',
  youHave: 'You already have {title}',
  open: 'Open',
  checking: 'Checking your library…',
};

const es: typeof en = {
  reasonLink: 'Mismo enlace',
  reasonReel: 'Mismo reel de Instagram',
  reasonTitle: 'Mismo título que una que ya tienes',
  reasonIngredients: '{shared} de {total} ingredientes iguales',
  alreadySavedTitle: 'Ya guardaste esta receta',
  alreadySavedBody: 'Mealy no la importará otra vez, así no tendrás dos copias.',
  openMine: 'Abrir mi receta',
  importAnyway: 'Importar otra copia',
  youHave: 'Ya tienes {title}',
  open: 'Abrir',
  checking: 'Revisando tu biblioteca…',
};

const fr: typeof en = {
  reasonLink: 'Même lien',
  reasonReel: 'Même reel Instagram',
  reasonTitle: 'Même titre qu’une recette existante',
  reasonIngredients: '{shared} ingrédients sur {total} identiques',
  alreadySavedTitle: 'Vous avez déjà enregistré cette recette',
  alreadySavedBody: 'Mealy ne l’importera pas une seconde fois, pour éviter les doublons.',
  openMine: 'Ouvrir ma recette',
  importAnyway: 'Importer une deuxième copie',
  youHave: 'Vous avez déjà {title}',
  open: 'Ouvrir',
  checking: 'Vérification de votre bibliothèque…',
};

const it: typeof en = {
  reasonLink: 'Stesso link',
  reasonReel: 'Stesso reel di Instagram',
  reasonTitle: 'Stesso titolo di una che hai già',
  reasonIngredients: '{shared} ingredienti su {total} uguali',
  alreadySavedTitle: 'Hai già salvato questa ricetta',
  alreadySavedBody: 'Mealy non la importerà di nuovo, così non avrai due copie.',
  openMine: 'Apri la mia ricetta',
  importAnyway: 'Importa una seconda copia',
  youHave: 'Hai già {title}',
  open: 'Apri',
  checking: 'Controllo la tua libreria…',
};

export const duplicates = { en, es, fr, it };
