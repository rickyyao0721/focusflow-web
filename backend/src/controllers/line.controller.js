import { ok } from '../utils/http.js';
import * as line from '../services/line.service.js';

export const bindToken = async (req, res) => ok(res, await line.generateBindToken(req.user, req.body ?? {}), 201);
export const unbind = async (req, res) => ok(res, await line.unbind(req.user));
export const webhook = async (req, res) => ok(res, await line.processWebhookEvents(req.body?.events));
