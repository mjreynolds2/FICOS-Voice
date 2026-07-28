import { z } from "zod";
import { QueueOperatorAction } from "@/generated/prisma/enums";

export const operateQueueItemSchema = z.object({
  queueItemId: z.string().min(1),
  action: z.enum(QueueOperatorAction),
  reason: z.string().trim().min(3).max(1000),
  failureMessage: z.string().trim().max(2000).optional(),
  nextAttemptAt: z.date().optional(),
});

export type OperateQueueItemInput = z.input<typeof operateQueueItemSchema>;
