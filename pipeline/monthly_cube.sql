-- One row per month, plant, product line and region.
-- Only additive measures are stored. The dashboard sums them for any filter and then
-- calculates ratios, because averaging pre-calculated percentages gives wrong answers.
WITH graded AS (
    SELECT
        *,
        DATE_TRUNC('month', order_date) AS month,
        delivered_date <= promised_date AND units_delivered >= units_ordered AS on_time_in_full
    FROM orders
)
SELECT
    month,
    plant,
    product_line,
    region,
    COUNT(*)                                                    AS orders,
    COUNT(*) FILTER (on_time_in_full)                           AS otif_orders,
    SUM(units_ordered)                                          AS units,
    ROUND(SUM(revenue))                                         AS revenue,
    ROUND(SUM(material_cost))                                   AS material,
    ROUND(SUM(conversion_cost))                                 AS conversion,
    ROUND(SUM(freight_cost))                                    AS freight,
    COUNT(*) FILTER (miss_reason = 'Carrier delay')             AS carrier_delay,
    COUNT(*) FILTER (miss_reason = 'Production delay')          AS production_delay,
    COUNT(*) FILTER (miss_reason = 'Stock shortage')            AS stock_shortage,
    COUNT(*) FILTER (miss_reason = 'Order error')               AS order_error
FROM graded
GROUP BY ALL
ORDER BY ALL;
