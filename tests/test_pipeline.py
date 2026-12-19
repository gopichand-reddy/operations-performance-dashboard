import pandas as pd
import pytest

from pipeline.build import DIMENSIONS, build_cube, to_payload
from pipeline.generate_orders import MONTHS, generate_orders


@pytest.fixture(scope="module")
def built():
    orders = generate_orders(n=8000, seed=7)
    return orders, build_cube(orders)[1]


def test_cube_keeps_every_order_and_dollar(built):
    orders, cube = built
    assert cube["orders"].sum() == len(orders)
    assert cube["units"].sum() == orders["units_ordered"].sum()
    assert cube["revenue"].sum() == pytest.approx(orders["revenue"].sum(), abs=len(cube) * 0.5)
    assert not cube.duplicated(DIMENSIONS).any()


def test_orders_stay_inside_the_24_months(built):
    orders, cube = built
    assert orders["order_date"].min() >= MONTHS[0]
    assert orders["order_date"].max() < MONTHS[-1] + pd.offsets.MonthBegin(1)
    assert cube["month"].nunique() == 24


def test_miss_reason_agrees_with_dates_and_quantities(built):
    orders, _ = built
    hit = ((orders["delivered_date"] <= orders["promised_date"])
           & (orders["units_delivered"] >= orders["units_ordered"]))
    assert (hit == (orders["miss_reason"] == "")).all()


def test_payload_decodes_back_to_the_cube(built):
    _, cube = built
    payload = to_payload(cube)
    first = payload["rows"][0]
    for i, dimension in enumerate(DIMENSIONS):
        value = cube[dimension].iloc[0]
        want = value.strftime("%Y-%m") if dimension == "month" else value
        assert payload["dimensions"][dimension][first[i]] == want
    assert len(payload["rows"]) == len(cube)
