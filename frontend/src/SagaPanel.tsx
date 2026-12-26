import { useState } from "react";
import { ExternalLink, Copy } from "lucide-react";
import { api } from "./api";
import { time } from "./labels";

type Step = { step: string; attempt: number; trace_id: string; created: string; detail: string };
const phases: Record<string, string> = {
  WAIT_DEPOSIT: "Chờ cọc",
  WAIT_DISPATCH: "Chờ giữ lịch",
  CONFIRMING: "Đang xác nhận",
  RELEASING: "Đang nhả lịch",
  REFUNDING: "Đang hoàn cọc",
  COMPENSATED: "Đã bù giao dịch",
  SUCCEEDED: "Đã chốt lịch",
  MANUAL_REVIEW: "Cần đối soát",
};
export function SagaPanel({ id, sagaId, live }: { id: string; sagaId: string; live: boolean }) {
  const [copied, setCopied] = useState("");
  const { data = [], isError } = api.useListQuery("orders/" + id + "/saga", {
    pollingInterval: live ? 1800 : 0,
  });
  const steps: Step[] = data;
  const phase = steps.at(-1)?.step;
  const copy = async (value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(value);
      setTimeout(() => setCopied(""), 1800);
    } catch {
      window.prompt("Sao chép mã", value);
    }
  };
  return (
    <section className="panel saga">
      <div className="row justify-between">
        <h3>Saga đặt lịch</h3>
        {phase && <span className={"tag " + phase}>{phases[phase] || phase}</span>}
      </div>
      <button type="button" className="saga-code" onClick={() => copy(sagaId)} title="Sao chép Saga ID">
        <Copy /> {copied === sagaId ? "Đã sao chép" : "Saga ID"} · {sagaId}
      </button>
      {isError && <p>Không tải được lịch sử Saga.</p>}
      {steps.map((v, i) => (
        <article key={i} className="saga-step">
          <span>{i + 1}</span>
          <div>
            <b>
              {v.step}
              {v.step === "CONFIRMING" ? " · " + v.attempt + "/3" : ""}
            </b>
            <p>{v.detail}</p>
            <small>{time(v.created)}</small>
            {steps[i - 1]?.trace_id !== v.trace_id && !/^0+$/.test(v.trace_id) && (
              <div className="row">
                <a
                  className="trace-link"
                  target="_blank"
                  rel="noreferrer"
                  href={"http://localhost:16686/trace/" + v.trace_id}
                  title={v.trace_id}
                >
                  Jaeger · {v.trace_id.slice(0, 10)}… <ExternalLink size={14} />
                </a>
                <button type="button" className="saga-code" onClick={() => copy(v.trace_id)}>
                  <Copy />
                  {copied === v.trace_id ? "Đã sao chép" : "Trace ID"}
                </button>
              </div>
            )}
          </div>
        </article>
      ))}
      <p>
        Jaeger có thể cần vài giây để nhận đủ các span. Các bước liên tiếp cùng Trace ID dùng chung một
        liên kết.
      </p>
    </section>
  );
}
