import { ok } from '../utils/http.js';
import * as auth from '../services/auth.service.js';

export const register = async (req, res) => ok(res, await auth.registerStudent(req.body ?? {}), 201);
export const login = async (req, res) => ok(res, await auth.login({ ...(req.body ?? {}), adminPortal: false }));
export const adminLogin = async (req, res) => ok(res, await auth.login({ ...(req.body ?? {}), adminPortal: true }));
export const forgotPassword = async (req, res) => ok(res, await auth.requestPasswordReset(req.body?.email));
export const resetPassword = async (req, res) => ok(res, await auth.confirmPasswordReset(req.body ?? {}));
