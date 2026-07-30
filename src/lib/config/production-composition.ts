/**
 * Public composition-root facade. Registry construction remains private in
 * the webhook framework; consumers receive only the completed composition.
 */
export {
  loadProductionCompositionFromEnvironment,
  type ProductionComposition,
} from "@/lib/webhooks/webhook-framework";
