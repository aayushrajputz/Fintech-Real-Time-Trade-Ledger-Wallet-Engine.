import { Request, Response, NextFunction } from 'express';
import { AppError } from '../errors/app-errors.js';
import { ZodError } from 'zod';
import { logger } from '../utils/logger.js';

export const globalErrorHandler = (
    err: Error,
    req: Request,
    res: Response,
    next: NextFunction
): any => {
    if (err instanceof AppError) {
        return res.status(err.statusCode).json({
            success: false,
            error: {
                message: err.message,
                statusCode: err.statusCode
            }
        });
    }

    if ((err as any)?.code === "P2002") {
        return res.status(409).json({
            success: false,
            error: {
                message: "A record with these details already exists",
                statusCode: 409
            }
        });
    }

    if (err instanceof ZodError) {
        return res.status(400).json({
            success: false,
            error: {
                message: "Validation Error",
                statusCode: 400,
                details: err.issues.map((e) => ({
                    field: e.path.join("."),
                    message: e.message
                }))
            }
        });
    }


    logger.error("SYSTEM ERROR", err);


    return res.status(500).json({
        success: false,
        error: {
            message: "Something went wrong on our end",
            statusCode: 500
        }
    });
};


