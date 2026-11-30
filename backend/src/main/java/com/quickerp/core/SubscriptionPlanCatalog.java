package com.quickerp.core;

import java.util.List;

/** Plan names accepted by platform subscription management. Prices and limits are tenant configuration. */
public final class SubscriptionPlanCatalog {
    public static final List<String> NAMES = List.of("starter", "business", "enterprise", "custom");
    private SubscriptionPlanCatalog() {}
}
