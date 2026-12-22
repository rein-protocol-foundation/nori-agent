# GenAI queries for Nori gateway traces

Use these Axiom Processing Language (APL) queries to inspect the production Slack and Discord gateway traces in `nori-traces`. Paste one query into the query editor and select a time range. For a dashboard, bind the optional string parameter `param_service` to `nori-slack` or `nori-discord`. An empty value includes both. These names must match the exporter’s `serviceName` for the period you are investigating.

Start with **Span sources and freshness** if a chart is empty. The request charts count observed inference spans. The token charts read separate `openclaw.model.usage` records. A request can produce both kinds of span. Check **Usage reporting coverage** before interpreting a zero token sum: a missing field means the exporter did not report that measurement.

The provider field can be `attributes.gen_ai.provider.name` or the older `attributes.gen_ai.system`. The model request charts try both fields and group unattributed spans under `unknown`.

## Model request volume

```kusto
declare query_parameters(param_service:string = '');
['nori-traces']
| where ['service.name'] in ('nori-slack', 'nori-discord')
    and ['resource.deployment.environment.name'] == 'production'
| where isempty(param_service) or ['service.name'] == param_service
| where name != 'openclaw.model.usage'
    and ['attributes.gen_ai.operation.name'] in ('chat', 'text_completion', 'generate_content')
| extend provider=coalesce(
    column_ifexists('attributes.gen_ai.provider.name', ''),
    column_ifexists('attributes.gen_ai.system', ''), 'unknown'),
    model=coalesce(column_ifexists('attributes.gen_ai.request.model', ''), 'unknown')
| summarize requests=count()
    by bin_auto(_time), ['service.name'], provider, model
```

## Model request error rate

```kusto
declare query_parameters(param_service:string = '');
['nori-traces']
| where ['service.name'] in ('nori-slack', 'nori-discord')
    and ['resource.deployment.environment.name'] == 'production'
| where isempty(param_service) or ['service.name'] == param_service
| where name != 'openclaw.model.usage'
    and ['attributes.gen_ai.operation.name'] in ('chat', 'text_completion', 'generate_content')
| extend provider=coalesce(
    column_ifexists('attributes.gen_ai.provider.name', ''),
    column_ifexists('attributes.gen_ai.system', ''), 'unknown'),
    model=coalesce(column_ifexists('attributes.gen_ai.request.model', ''), 'unknown')
| summarize error_rate_pct=100.0 * countif(error == true) / count()
    by bin_auto(_time), ['service.name'], provider, model
```

## Model request latency

```kusto
declare query_parameters(param_service:string = '');
['nori-traces']
| where ['service.name'] in ('nori-slack', 'nori-discord')
    and ['resource.deployment.environment.name'] == 'production'
| where isempty(param_service) or ['service.name'] == param_service
| where name != 'openclaw.model.usage'
    and ['attributes.gen_ai.operation.name'] in ('chat', 'text_completion', 'generate_content')
| extend provider=coalesce(
    column_ifexists('attributes.gen_ai.provider.name', ''),
    column_ifexists('attributes.gen_ai.system', ''), 'unknown'),
    model=coalesce(column_ifexists('attributes.gen_ai.request.model', ''), 'unknown')
| summarize p50_ms=percentile(duration / 1ms, 50), p95_ms=percentile(duration / 1ms, 95)
    by bin_auto(_time), ['service.name'], provider, model
```

## Reported input and output tokens

```kusto
declare query_parameters(param_service:string = '');
['nori-traces']
| where ['service.name'] in ('nori-slack', 'nori-discord')
    and ['resource.deployment.environment.name'] == 'production'
| where isempty(param_service) or ['service.name'] == param_service
| where name == 'openclaw.model.usage'
| extend provider=coalesce(
    column_ifexists('attributes.gen_ai.provider.name', ''),
    column_ifexists('attributes.gen_ai.system', ''), 'unknown'),
    model=coalesce(column_ifexists('attributes.gen_ai.request.model', ''), 'unknown')
| where isnotnull(['attributes.gen_ai.usage.input_tokens']) or isnotnull(['attributes.gen_ai.usage.output_tokens'])
| summarize input_tokens=sum(['attributes.gen_ai.usage.input_tokens']),
    output_tokens=sum(['attributes.gen_ai.usage.output_tokens'])
    by bin_auto(_time), ['service.name'], model
```

## Tool executions and errors

```kusto
declare query_parameters(param_service:string = '');
['nori-traces']
| where ['service.name'] in ('nori-slack', 'nori-discord')
    and ['resource.deployment.environment.name'] == 'production'
| where isempty(param_service) or ['service.name'] == param_service
| where ['attributes.gen_ai.operation.name'] == 'execute_tool'
| extend tool=coalesce(column_ifexists('attributes.gen_ai.tool.name', ''), 'unknown')
| summarize executions=count(), errors=countif(error == true)
    by bin_auto(_time), ['service.name'], tool
```

## Tool latency

```kusto
declare query_parameters(param_service:string = '');
['nori-traces']
| where ['service.name'] in ('nori-slack', 'nori-discord')
    and ['resource.deployment.environment.name'] == 'production'
| where isempty(param_service) or ['service.name'] == param_service
| where ['attributes.gen_ai.operation.name'] == 'execute_tool'
| extend tool=coalesce(column_ifexists('attributes.gen_ai.tool.name', ''), 'unknown')
| summarize p50_ms=percentile(duration / 1ms, 50), p95_ms=percentile(duration / 1ms, 95)
    by bin_auto(_time), ['service.name'], tool
```

## Usage reporting coverage

```kusto
declare query_parameters(param_service:string = '');
['nori-traces']
| where ['service.name'] in ('nori-slack', 'nori-discord')
    and ['resource.deployment.environment.name'] == 'production'
| where isempty(param_service) or ['service.name'] == param_service
| where name == 'openclaw.model.usage'
| extend provider=coalesce(
    column_ifexists('attributes.gen_ai.provider.name', ''),
    column_ifexists('attributes.gen_ai.system', ''), 'unknown'),
    model=coalesce(column_ifexists('attributes.gen_ai.request.model', ''), 'unknown')
| summarize records=count(),
    input_reports=countif(isnotnull(['attributes.gen_ai.usage.input_tokens'])),
    output_reports=countif(isnotnull(['attributes.gen_ai.usage.output_tokens'])),
    input_tokens=sum(['attributes.gen_ai.usage.input_tokens']),
    output_tokens=sum(['attributes.gen_ai.usage.output_tokens']),
    latest=max(_time)
    by ['service.name'], provider, model
| order by records desc
```

## Span sources and freshness

```kusto
declare query_parameters(param_service:string = '');
['nori-traces']
| where ['service.name'] in ('nori-slack', 'nori-discord')
    and ['resource.deployment.environment.name'] == 'production'
| where isempty(param_service) or ['service.name'] == param_service
| where isnotempty(['attributes.gen_ai.operation.name'])
| summarize spans=count(), error_spans=countif(error == true),
    latest=max(_time)
    by ['service.name'], name, ['attributes.gen_ai.operation.name']
| order by spans desc
```
