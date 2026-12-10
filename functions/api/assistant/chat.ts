import { assistantRoute, methodNotAllowed, type PagesContext } from "../../_lib/assistantRoute";

export const onRequestPost = (context: PagesContext) => assistantRoute(context, "chat");
export const onRequestGet = methodNotAllowed;
