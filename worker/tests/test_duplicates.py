"""Duplicate-recipe matcher (mirror of app/src/lib/duplicates.ts)."""

from mealy_worker.duplicates import find_duplicate, normalize_source_url, normalize_title

LIBRARY = [
    {
        "id": "pollo",
        "title": "Pollo, verduras, aceitunas y limón al horno",
        "recipe_sources": [{"url": "https://www.instagram.com/reel/DdlCpVAIrK6/?stkn=abc"}],
    },
    {
        "id": "leek",
        "title": "Leek Frittata",
        "recipe_translations": [{"title": "Frittata de puerro", "ingredients": []}],
    },
    {
        "id": "dakos",
        "title": "Dakos salad",
        "ingredients": [{"name": n} for n in ["tomatoes", "capers", "olives", "red onion", "rusks", "feta"]],
    },
    {"id": "mine", "title": "Leek Frittata", "variant_of": "leek"},
]


def test_normalize_source_url():
    assert normalize_source_url("https://www.instagram.com/reel/DZX_TGdi_HE/?igsi=1") == "instagram:DZX_TGdi_HE"
    assert normalize_source_url("https://www.youtube.com/watch?v=abc&t=3") == "youtube:abc"
    assert normalize_source_url("https://www.Example.com/R/?utm=1") == "example.com/r"
    assert normalize_source_url("two eggs") is None


def test_normalize_title():
    assert normalize_title("25. Keftedes Arni!") == "keftedes arni"
    assert normalize_title("POLLO A LA NARANJA") == normalize_title("Pollo a la naranja")


def test_same_reel_different_share_token():
    m = find_duplicate(
        title="x", url="https://instagram.com/reel/DdlCpVAIrK6/", ingredient_names=[], library=LIBRARY
    )
    assert m and m.recipe_id == "pollo" and m.reason == "link"


def test_title_in_another_language():
    m = find_duplicate(title="Frittata de Puerro", url=None, ingredient_names=[], library=LIBRARY)
    assert m and m.recipe_id == "leek" and m.reason == "title"


def test_nearly_same_ingredients():
    m = find_duplicate(
        title="Greek salad",
        url=None,
        ingredient_names=["Tomatoes", "capers", "olives", "red onion", "rusks", "feta"],
        library=LIBRARY,
    )
    assert m and m.recipe_id == "dakos" and m.reason == "ingredients"


def test_excludes_itself_and_variants():
    assert find_duplicate(title="Leek Frittata", url=None, ingredient_names=[], library=LIBRARY, exclude_id="leek") is None


def test_new_dish():
    assert find_duplicate(title="Lomo saltado", url="https://e.com/l", ingredient_names=[], library=LIBRARY) is None
