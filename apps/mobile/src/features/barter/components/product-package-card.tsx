import React from "react";
import { ProductPackageCardHero } from "./product-package-card-hero";
import type { PackageCardLayoutProps } from "./product-card-parts";

/**
 * The gondola card, in the one layout the gondola draws.
 *
 * It used to dispatch between two layouts under validation; the quantity-first
 * one is the survivor, so the public name stays here and the hierarchy lives in
 * the hero file. Every fact the card renders still comes from the same
 * `packageItem` through the same `product-card-copy` module.
 */
export function ProductPackageCard(props: PackageCardLayoutProps) {
  return <ProductPackageCardHero {...props} />;
}
