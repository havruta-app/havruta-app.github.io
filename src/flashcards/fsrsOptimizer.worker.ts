/// <reference lib="webworker" />
import { fit } from "./fit";
import type { ReviewLog } from "./fsrs";
self.onmessage = (e: MessageEvent<ReviewLog[]>) => { self.postMessage(fit(e.data)); };
