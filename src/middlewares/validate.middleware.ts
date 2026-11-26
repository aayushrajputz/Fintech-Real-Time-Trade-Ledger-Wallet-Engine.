import { Request, Response, NextFunction } from "express";
import { ZodObject } from "zod";

export const validateRequest = (schema: ZodObject) => {
    return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
        try {
            const parsed = await schema.parseAsync({
                body: req.body,
                query: req.query,
                params: req.params,
            });

            // Apply validated/sanitized body back onto the request.
            // (req.query/req.params are read-only getters in Express 5.)
            if (parsed.body !== undefined) req.body = parsed.body;

            next();
        } catch (error) {
            next(error)
        }
    }
}   
