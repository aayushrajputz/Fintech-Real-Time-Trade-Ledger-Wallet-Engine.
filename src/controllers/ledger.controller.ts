import { Request, Response, NextFunction } from "express";
import { prisma } from "../config/db.js";
import * as walletRepo from "../repositories/wallet.repository.js";
import { BadRequestError } from "../errors/app-errors.js";

const MAX_LEDGER_LIMIT = 100;

export const getLedgerHistory = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const userId = req.user!.id;
        const limit = Math.min(Math.max(Number(req.query.limit) || 15, 1), MAX_LEDGER_LIMIT);
        const cursor = (req.query.cursor as string | undefined) || undefined;

        const wallet = await prisma.wallet.findUnique({
            where: { userId }
        });

        if (!wallet) {
            return res.status(200).json({
                success: true,
                data: [],
                nextCursor: null
            });
        }

        const entries = await walletRepo.getLedgerHistory(wallet.id, limit, cursor);
        const nextCursor = entries.length === limit ? entries[entries.length - 1].id : null;

        return res.status(200).json({
            success: true,
            data: entries,
            nextCursor
        });
    } catch (error) {
        next(error);
    }
};
