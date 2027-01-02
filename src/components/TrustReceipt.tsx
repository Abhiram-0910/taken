import React from 'react';
import { TrustReceiptInfo } from '@/lib/providers';
import { CheckCircle, ShieldAlert, Clock, Globe, Server } from 'lucide-react';

interface TrustReceiptProps {
  receipt: TrustReceiptInfo;
}

export function TrustReceipt({ receipt }: TrustReceiptProps) {
  const isDirect = receipt.routing === 'Direct Client-Side';
  const isSuccess = receipt.httpStatus >= 200 && receipt.httpStatus < 300;

  return (
    <div className="mt-4 p-4 rounded-sm border border-[#e5dfd3] bg-[#f9f7f1] text-sm text-ink shadow-sm font-ibm-plex-mono">
      <div className="flex items-center justify-between border-b border-[#e5dfd3] pb-3 mb-3">
        <div className="flex items-center gap-2 text-ink font-bold uppercase tracking-widest text-xs">
          <ShieldAlert className="w-4 h-4 text-brass" />
          Transparency Receipt
        </div>
        <div className="text-xs text-ink/50">
          {new Date(receipt.timestamp).toLocaleTimeString([], { hour12: false, hour: '2-digit', minute:'2-digit', second:'2-digit' })}
        </div>
      </div>
      
      <div className="space-y-2 text-xs">
        <div className="flex justify-between items-center bg-black/5 p-2 rounded-sm border border-black/5">
          <span className="text-ink/60 flex items-center gap-2">
            <Globe className="w-3 h-3" /> Target URL
          </span>
          <span className="text-ink truncate max-w-[60%] font-semibold">{receipt.targetUrl}</span>
        </div>

        <div className="flex justify-between items-center bg-black/5 p-2 rounded-sm border border-black/5">
          <span className="text-ink/60 flex items-center gap-2">
            {isDirect ? <Globe className="w-3 h-3" /> : <Server className="w-3 h-3" />}
            Routing
          </span>
          <span className={isDirect ? "text-stamp-green font-bold" : "text-brass font-bold"}>
            {receipt.routing}
          </span>
        </div>

        <div className="flex justify-between items-center bg-black/5 p-2 rounded-sm border border-black/5">
          <span className="text-ink/60 flex items-center gap-2">
            <CheckCircle className="w-3 h-3" /> Status
          </span>
          <span className={isSuccess ? "text-stamp-green font-bold" : "text-stamp-red font-bold"}>
            {receipt.httpStatus}
          </span>
        </div>

        <div className="flex justify-between items-center bg-black/5 p-2 rounded-sm border border-black/5">
          <span className="text-ink/60 flex items-center gap-2">
            <Clock className="w-3 h-3" /> Latency
          </span>
          <span className="text-ink font-semibold">{receipt.responseTimeMs}ms</span>
        </div>
      </div>

      {!isDirect && (
        <div className="mt-4 p-3 bg-brass/10 border border-brass/30 rounded-sm text-ink/80 leading-relaxed text-xs">
          <strong className="text-brass">Security Note:</strong> Your key was passed through our server for this one request due to {receipt.provider}&apos;s edge layer blocking direct browser calls. It was held only in-memory and was immediately dropped. It was never logged or stored.
        </div>
      )}
    </div>
  );
}
