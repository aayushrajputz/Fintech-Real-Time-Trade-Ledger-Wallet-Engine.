import { z } from "zod";

export const createOrderSchema = z.object({
    body: z.object({
        symbol: z.string().min(1, "Symbol is required"),
        type: z.enum(["LIMIT", "MARKET"]),
        quantity: z.number().positive("Quantity must be positive").refine((v) => Number.isFinite(v), "Quantity must be finite"),
        price: z.number().positive("Price must be positive").refine((v) => Number.isFinite(v), "Price must be finite").optional(),
        side: z.enum(["BUY", "SELL"])
    }).refine(data => {
        // MARKET orders are not yet supported by the matching engine
        // (they require a live reference price). Reject them explicitly
        // instead of letting price=0 orders get stuck PENDING forever.
        if (data.type === "MARKET") {
            return false;
        }
        if (data.type === "LIMIT" && data.price === undefined) {
            return false;
        }
        return true;
    }, {
        message: "MARKET orders are not supported; LIMIT orders require a positive price",
        path: ["price"]
    })
});
