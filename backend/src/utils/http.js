// 統一成功與錯誤格式（手冊 3-3）：{ success, data } / { success:false, error:{code,message} }
export const ok = (res, data = null, status = 200) => res.status(status).json({ success: true, data });

export const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
