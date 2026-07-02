from __future__ import annotations

import pytest

from uncommon_route.router.types import RoutingMode, ServedQuality, Tier
from uncommon_route.routing_config_store import InMemoryRoutingConfigStorage, RoutingConfigStore


def test_set_tier_marks_override_and_normalizes_fallback() -> None:
    store = RoutingConfigStore(storage=InMemoryRoutingConfigStorage())

    payload = store.set_tier(
        RoutingMode.AUTO,
        Tier.SIMPLE,
        primary="openai/gpt-4o-mini",
        fallback=["openai/gpt-4o-mini", "moonshot/kimi-k2.5", "moonshot/kimi-k2.5", ""],
    )

    row = payload["modes"]["auto"]["tiers"]["SIMPLE"]
    assert row["primary"] == "openai/gpt-4o-mini"
    assert row["fallback"] == ["moonshot/kimi-k2.5"]
    assert row["overridden"] is True
    assert row["hard_pin"] is False
    assert row["selection_mode"] == "adaptive"


def test_set_tier_can_enable_hard_pin() -> None:
    store = RoutingConfigStore(storage=InMemoryRoutingConfigStorage())

    payload = store.set_tier(
        RoutingMode.AUTO,
        Tier.SIMPLE,
        primary="openai/gpt-4o-mini",
        fallback=["moonshot/kimi-k2.5"],
        hard_pin=True,
    )

    row = payload["modes"]["auto"]["tiers"]["SIMPLE"]
    assert row["hard_pin"] is True
    assert row["selection_mode"] == "hard-pin"


def test_reset_to_default_clears_override() -> None:
    store = RoutingConfigStore(storage=InMemoryRoutingConfigStorage())

    store.set_tier(
        RoutingMode.AUTO,
        Tier.SIMPLE,
        primary="openai/gpt-4o-mini",
        fallback=["moonshot/kimi-k2.5"],
    )
    payload = store.reset_tier(RoutingMode.AUTO, Tier.SIMPLE)

    row = payload["modes"]["auto"]["tiers"]["SIMPLE"]
    assert row["primary"] == ""
    assert row["fallback"] == []
    assert row["overridden"] is False


def test_setting_default_values_drops_override() -> None:
    store = RoutingConfigStore(storage=InMemoryRoutingConfigStorage())

    payload = store.export()

    row = payload["modes"]["fast"]["tiers"]["SIMPLE"]
    assert row["primary"] == ""
    assert row["fallback"] == []
    assert row["overridden"] is False
    assert row["selection_mode"] == "adaptive"


def test_default_mode_can_be_persisted() -> None:
    store = RoutingConfigStore(storage=InMemoryRoutingConfigStorage())

    payload = store.set_default_mode(RoutingMode.BEST)

    assert payload["default_mode"] == "best"


def test_reset_clears_default_mode_and_overrides() -> None:
    store = RoutingConfigStore(storage=InMemoryRoutingConfigStorage())

    store.set_default_mode(RoutingMode.FAST)
    store.set_tier(
        RoutingMode.AUTO,
        Tier.SIMPLE,
        primary="openai/gpt-4o-mini",
        fallback=["moonshot/kimi-k2.5"],
    )

    payload = store.reset()

    assert payload["default_mode"] == "auto"
    assert payload["modes"]["auto"]["tiers"]["SIMPLE"]["primary"] == ""
    assert payload["modes"]["auto"]["tiers"]["SIMPLE"]["overridden"] is False
    assert payload["default_model_pool"] == []


def test_default_model_pool_persists_pricing_and_capabilities() -> None:
    storage = InMemoryRoutingConfigStorage()
    store = RoutingConfigStore(storage=storage)

    payload = store.set_default_model_pool([
        {
            "model": "custom/simple",
            "tier": "SIMPLE",
            "served_quality": "premium",
            "pricing": {"input": 0.1, "output": 0.2, "cache_read": 0.03, "cache_write": 0.04},
            "capabilities": {"tool_calling": True, "vision": True, "reasoning": False},
        },
        {
            "model": "custom/medium",
            "tier": "MEDIUM",
            "pricing": {"input": 0.5, "output": 1.0},
        },
    ])

    assert [entry["model"] for entry in payload["default_model_pool"]] == ["custom/simple", "custom/medium"]
    assert payload["default_model_pool"][0]["served_quality"] == "premium"
    assert payload["default_model_pool"][1]["served_quality"] == "balanced"
    assert payload["default_model_pool"][0]["pricing"]["cache_read"] == 0.03
    assert payload["default_model_pool"][0]["capabilities"]["tool_calling"] is True

    reloaded = RoutingConfigStore(storage=storage)
    cfg = reloaded.config()
    assert [entry.model for entry in cfg.default_model_pool] == ["custom/simple", "custom/medium"]
    assert cfg.default_model_pool[0].served_quality is ServedQuality.PREMIUM
    assert cfg.default_model_pool[1].served_quality is ServedQuality.BALANCED
    assert cfg.default_model_pool[0].pricing.cached_input_price == 0.03
    assert cfg.model_capabilities["custom/simple"].vision is True


def test_default_model_pool_requires_input_and_output_pricing() -> None:
    store = RoutingConfigStore(storage=InMemoryRoutingConfigStorage())

    with pytest.raises(ValueError, match="pricing.output is required"):
        store.set_default_model_pool([
            {
                "model": "custom/simple",
                "tier": "SIMPLE",
                "pricing": {"input": 0.1},
            }
        ])


def test_default_model_pool_rejects_invalid_served_quality() -> None:
    store = RoutingConfigStore(storage=InMemoryRoutingConfigStorage())

    with pytest.raises(ValueError, match="served_quality must be economy, balanced, or premium"):
        store.set_default_model_pool([
            {
                "model": "custom/simple",
                "tier": "SIMPLE",
                "served_quality": "elite",
                "pricing": {"input": 0.1, "output": 0.2},
            }
        ])


def test_default_model_pool_reset_clears_entries() -> None:
    store = RoutingConfigStore(storage=InMemoryRoutingConfigStorage())
    store.set_default_model_pool([
        {"model": "custom/simple", "tier": "SIMPLE", "pricing": {"input": 0.1, "output": 0.2}}
    ])

    payload = store.reset_default_model_pool()

    assert payload["default_model_pool"] == []
    assert store.config().default_model_pool == []
