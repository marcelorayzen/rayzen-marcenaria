import { assistantRoute, methodNotAllowed, type PagesContext } from "../../_lib/assistantRoute";

export const onRequestPost = (context: PagesContext) => assistantRoute(context, "survey");
export const onRequestGet = methodNotAllowed;
