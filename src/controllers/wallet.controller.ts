import { Request, Response, NextFunction } from "express";
import * as walletService from "../services/wallet.service.js"
import { BadRequestError } from "../errors/app-errors.js";

const MAX_HISTORY_LIMIT = 100;

export const createWallet = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const userId = req.user!.id;
        const result = await walletService.createWallet(userId);
        res.status(201).json({
            success: true,
            message: "Wallet created successfully",
            result
        })
    } catch (error) {
        next(error)
    }
}

export const deposit = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const userId = req.user!.id
        const { amount } = req.body;
        const result = await walletService.deposit(userId, Number(amount));
        res.status(200).json({
            success: true,
            message: "Deposit successful",
            result
        })
    } catch (error) {
        next(error)
    }
}

export const withdraw = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const userId = req.user!.id;
        const { amount } = req.body;
        const result = await walletService.withdraw(userId, Number(amount));
        res.status(200).json({
            success: true,
            message: "Withdrawal successful",
            result
        })
    } catch (error) {
        next(error)
    }
}

export const transfer = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const userId = req.user!.id;
        const { toUserId, amount } = req.body;
        const result = await walletService.transfer(userId, toUserId, Number(amount));
        res.status(200).json({
            success: true,
            message: "Transfer successful",
            result
        })
    } catch (error) {
        next(error)
    }
}

export const airdrop = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const userId = req.user!.id;
        const { asset, amount } = req.body;
        const result = await walletService.airdrop(userId, asset, Number(amount));
        res.status(200).json({
            success: true,
            message: `Faucet: credited ${amount} ${asset}`,
            result
        })
    } catch (error) {
        next(error)
    }
}

export const getHistory = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const userId = req.user?.id;
        if (!userId) throw new BadRequestError("Unauthorized User")
        const limit = Math.min(Math.max(Number(req.query.limit) || 10, 1), MAX_HISTORY_LIMIT);
        const cursor = (req.query.cursor as string) || undefined;
        const history = await walletService.ledgerHistory(userId, limit, cursor);
        res.status(200).json({
            success: true,
            message: "History fetched successfully",
            history

        })
    } catch (error) {
        next(error)
    }
}
