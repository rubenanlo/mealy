"""Deterministic recipe language detection."""

from mealy_worker.language import detect_language
from mealy_worker.structure import recipe_from_json_ld

ONION_SOUP_STEPS = [
    "Melt butter in a heavy Dutch oven over medium heat. Add onions and ½ teaspoon salt, "
    "stir and cover, letting onions soften for 5 minutes.",
    "Remove lid and let onions caramelize until golden brown, stirring every few minutes.",
    "Heat the broiler. Ladle the soup into bowls and top with the toasted bread and cheese.",
]


def test_detects_each_supported_language():
    assert detect_language(" ".join(ONION_SOUP_STEPS)) == "en"
    assert detect_language(
        "Pon a hervir el caldo con la cebolla y añade una cucharada de aceite hasta que esté dorada."
    ) == "es"
    assert detect_language(
        "Faire revenir l'oignon dans l'huile, ajoutez le sel et laissez cuire à feu doux pour 10 minutes."
    ) == "fr"
    assert detect_language(
        "Aggiungi la cipolla nella pentola con l'olio e il sale, cuoci a fuoco basso per 10 minuti."
    ) == "it"
    assert detect_language(
        "Tallem el rap i l'afegim a la cassola amb la ceba i l'oli, fins que estigui daurat, amb una mica de sal."
    ) == "ca"


def test_too_little_text_is_unknown():
    assert detect_language("French Onion Soup") is None
    assert detect_language("") is None


def test_json_ld_without_in_language_is_detected_not_french():
    # NYT Cooking ships no inLanguage; the dish name is French but the recipe is English.
    recipe = recipe_from_json_ld(
        {
            "@type": "Recipe",
            "name": "French Onion Soup",
            "recipeIngredient": ["4 tablespoons unsalted butter", "3 pounds yellow onions"],
            "recipeInstructions": [{"@type": "HowToStep", "text": t} for t in ONION_SOUP_STEPS],
        }
    )
    assert recipe is not None and recipe.language == "en"


def test_json_ld_in_language_wins_and_is_two_letters():
    recipe = recipe_from_json_ld(
        {
            "@type": "Recipe",
            "name": "Soup",
            "inLanguage": "en-US",
            "recipeIngredient": ["1 onion"],
            "recipeInstructions": "Cook it.",
        }
    )
    assert recipe is not None and recipe.language == "en"
