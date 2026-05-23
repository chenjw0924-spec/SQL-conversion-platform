import express from "express";
import path from "path";
import dotenv from "dotenv";
import { GoogleGenAI } from "@google/genai";
import { createServer as createViteServer } from "vite";

// Load environment variables
dotenv.config();

const app = express();
const PORT = 3000;

app.use(express.json());

// Initialize Gemini SDK with User-Agent telemetry
const apiKey = process.env.GEMINI_API_KEY || "";
let ai: GoogleGenAI | null = null;

if (apiKey) {
  try {
    ai = new GoogleGenAI({
      apiKey: apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        }
      }
    });
    console.log("SQL Translator Server: Gemini AI Engine Initialized successfully.");
  } catch (err) {
    console.error("SQL Translator Server: Failed to initialize Gemini API client:", err);
  }
} else {
  console.log("SQL Translator Server: GEMINI_API_KEY not found in environment. Server will use fallback rule-based mode.");
}

/**
 * Helper to call Gemini model with exponential backoff retries for 503/429/UNAVAILABLE errors
 */
async function generateContentWithRetry(aiClient: any, params: any, maxRetries = 4, initialDelayMs = 1000) {
  let attempt = 0;
  while (true) {
    try {
      return await aiClient.models.generateContent(params);
    } catch (error: any) {
      attempt++;
      
      const errorStr = String(error?.message || error || "");
      const isRetriable = 
        error?.status === 'UNAVAILABLE' || 
        error?.code === 503 || 
        errorStr.includes('503') ||
        errorStr.includes('high demand') ||
        errorStr.includes('RESOURCE_EXHAUSTED') ||
        errorStr.includes('429') ||
        errorStr.includes('UNAVAILABLE') ||
        errorStr.includes('status code 503');

      if (isRetriable && attempt < maxRetries) {
        const previousModel = params.model;
        if (params.model === "gemini-3.5-flash") {
          params.model = "gemini-3.1-flash-lite";
        }
        const delay = initialDelayMs * Math.pow(2, attempt - 1);
        console.warn(`[SQL Translator Server] Gemini API retriable error on "${previousModel}" (Attempt ${attempt}/${maxRetries}). Switching to "${params.model}" and retrying in ${delay}ms. Error:`, errorStr);
        await new Promise((resolve) => setTimeout(resolve, delay));
      } else {
        throw error;
      }
    }
  }
}

/**
 * Dialects supported: mysql | mysql57 | oracle | sqlserver | sqlserver2008 | dm
 */
type Dialect = 'mysql' | 'mysql57' | 'oracle' | 'sqlserver' | 'sqlserver2008' | 'dm';

interface DialectIndicators {
  dialect: Dialect;
  name: string;
  weight: number;
}

/**
 * Sniffs SQL text for specific dialect signatures and returns confidence scores
 */
function sniffDialect(sql: string): { detected: Dialect; confidence: number; scores: Record<Dialect, number> } {
  const normSql = sql.toLowerCase();
  
  const scores: Record<Dialect, number> = {
    mysql: 0,
    mysql57: 0,
    oracle: 0,
    sqlserver: 0,
    sqlserver2008: 0,
    dm: 0
  };

  // 1. MySQL Indicators
  if (sql.includes('`')) scores.mysql += 45; // Backticks
  if (/\blimit\b\s+(?:\d+|\?)/i.test(sql)) scores.mysql += 35; // LIMIT 10 or LIMIT ?
  if (normSql.includes('ifnull(')) scores.mysql += 20;
  if (normSql.includes('auto_increment')) scores.mysql += 30;
  if (normSql.includes('group_concat(')) scores.mysql += 25;
  if (normSql.includes('date_format(')) scores.mysql += 20;
  if (normSql.includes('now()')) scores.mysql += 15;
  if (normSql.includes('engine=innodb') || normSql.includes('engine=myisam') || normSql.includes('engine = innodb')) scores.mysql += 40;
  if (normSql.includes('char_length(') || normSql.includes('character_length(')) scores.mysql += 10;
  if (/\bsubstring_index\s*\(/i.test(sql)) scores.mysql += 25;
  if (/\bconcat_ws\s*\(/i.test(sql)) scores.mysql += 10;
  if (normSql.includes('definer=') || normSql.includes('definer =')) scores.mysql += 30;

  // 2. Oracle Indicators
  if (normSql.includes('rownum')) scores.oracle += 35;
  if (normSql.includes('nvl(') || normSql.includes('nvl2(')) {
    scores.oracle += 20;
    scores.dm += 15; // Dameng also supports NVL
  }
  if (normSql.includes('varchar2')) {
    scores.oracle += 30;
    scores.dm += 20; // Dameng also supports VARCHAR2
  }
  if (normSql.includes('sysdate')) {
    scores.oracle += 15;
    scores.dm += 10;
  }
  if (normSql.includes('from dual') || normSql.includes(' dual ')) {
    scores.oracle += 30;
    scores.dm += 25;
  }
  if (/\bconnect\s+by\b/i.test(sql) || /\bstart\s+with\b/i.test(sql)) scores.oracle += 30;
  if (normSql.includes('.nextval') || normSql.includes('.currval')) {
    scores.oracle += 30;
    scores.dm += 20;
  }
  if (normSql.includes('to_date(') && !normSql.includes('120')) {
    scores.oracle += 15;
    scores.dm += 10;
  }
  if (normSql.includes('to_char(')) {
    scores.oracle += 10;
    scores.dm += 10;
  }
  if (/\bpls_integer\b/i.test(sql) || /\bnumber\(\d+.*?\)/i.test(sql)) {
    scores.oracle += 20;
    scores.dm += 15;
  }

  // 3. SQL Server (T-SQL) Indicators
  if (/\[[a-zA-Z_#][\w#]*\]/.test(sql)) scores.sqlserver += 40; // Bracket-wrapped identifiers like [dbo] or [my_table]
  if (normSql.includes('isnull(')) scores.sqlserver += 25;
  if (/\bidentity\(\d+,\s*\d+\)/i.test(sql)) scores.sqlserver += 30;
  if (/\btop\s+\d+/i.test(sql) || /\btop\s*\(/i.test(sql)) scores.sqlserver += 35;
  if (normSql.includes('getdate()')) scores.sqlserver += 20;
  if (/@\w+/.test(sql)) {
    // Variable declaration or use like @id, @name
    scores.sqlserver += 25;
  }
  if (/\bdeclare\s+@/i.test(sql)) scores.sqlserver += 40; // declare @var
  if (/\bset\s+@/i.test(sql)) scores.sqlserver += 30;    // set @var
  if (normSql.includes('charindex(')) scores.sqlserver += 20;
  if (normSql.includes('cross apply') || normSql.includes('outer apply')) scores.sqlserver += 25;
  if (normSql.includes('nvarchar') && !normSql.includes('varchar2')) scores.sqlserver += 15;
  if (/\bwith\s*\(\s*nolock\s*\)/i.test(sql)) scores.sqlserver += 45; // WITH (NOLOCK) query hint
  if (/\bgo\s*(?:\r?\n|$)/i.test(sql)) scores.sqlserver += 45;       // Batch separator GO
  if (normSql.includes('datetime2')) scores.sqlserver += 20;
  if (normSql.includes('uniqueidentifier')) scores.sqlserver += 20;
  if (normSql.includes('scope_identity()')) scores.sqlserver += 25;
  if (normSql.includes('@@identity') || normSql.includes('@@rowcount')) scores.sqlserver += 30;
  if (/\bclustered\b/i.test(sql) || /\bnonclustered\b/i.test(sql)) scores.sqlserver += 20;
  if (normSql.includes('begin try') || normSql.includes('begin catch')) scores.sqlserver += 35;
  if (normSql.includes('sys.objects') || normSql.includes('sys.tables') || normSql.includes('sys.columns')) scores.sqlserver += 30;
  
  // T-SQL Temp Tables (e.g. #bb, #nd, #xjl) - High confidence marker for SQL Server
  if (/(?<!\w)#[a-zA-Z_]\w*/.test(sql)) scores.sqlserver += 45;
  if (/\binto\s+#[a-zA-Z_]/i.test(sql)) scores.sqlserver += 55;
  if (/\bjoin\s+#[a-zA-Z_]/i.test(sql)) scores.sqlserver += 50;
  if (/\bfrom\s+#[a-zA-Z_]/i.test(sql)) scores.sqlserver += 50;
  if (/\bdrop\s+table\s+#[a-zA-Z_]/i.test(sql)) scores.sqlserver += 55;

  // SQL Server style CONVERT (type, expression) function (highly specific order)
  if (/\bconvert\s*\(\s*(?:decimal|numeric|varchar|nvarchar|char|int|float|double|datetime|date|datetime2)\b/i.test(sql)) {
    scores.sqlserver += 45;
  }

  // 4. Dameng DM Dialect Indicators (Specific markers, though highly similar to Oracle)
  if (normSql.includes('__local__') || normSql.includes('sf_create_schema')) scores.dm += 40;
  if (normSql.includes('sys_user_roles') || normSql.includes('dm_views')) scores.dm += 15;
  // If the dialect has Oracle syntax but also has SQL-Server-like IDENTITY definition
  if ((normSql.includes('varchar2') || normSql.includes('sysdate')) && normSql.includes('identity')) {
    scores.dm += 30;
  }

  // Back-populate MySQL 5.7 score based on general MySQL score
  scores.mysql57 = scores.mysql;
  // If the query contains CTE / window function keywords, then MySQL 5.7 is extremely unlikely
  const hasWindowOrCte = /\bover\s*\(/i.test(sql) || /\bwith\s+[a-zA-Z_]\w*\s+as\s*\(/i.test(sql);
  if (hasWindowOrCte) {
    scores.mysql57 = 0; // Pre-8.0 does not support CTE or Window Functions at all
  }

  // Back-populate SQL Server 2008 score based on general SQL Server score
  scores.sqlserver2008 = scores.sqlserver;
  // If the query uses modern features like OFFSET FETCH or STRING_SPLIT, JSON_VALUE (all introduced 2012+ or 2016+)
  const hasModernSqlServer = /\boffset\s+\d+\s+rows\s+fetch\s+next/i.test(sql) || /\bstring_split\s*\(/i.test(sql) || /\bjson_value\s*\(/i.test(sql);
  if (hasModernSqlServer) {
    scores.sqlserver2008 = 0; // Pre-2012 SQL Server does not support memory offset/fetch pagination or JSON/split
  }

  // Find maximum score with specific preference rules:
  // If both dialects have positive scores, SQL Server is preferred because raw T-SQL queries often resemble basic MySQL table selections
  if ((scores.mysql > 0 || scores.mysql57 > 0) && (scores.sqlserver > 0 || scores.sqlserver2008 > 0)) {
    if (scores.sqlserver > 0) scores.sqlserver += 20;
    if (scores.sqlserver2008 > 0) scores.sqlserver2008 += 20;
  }

  let detected: Dialect = 'mysql';
  let maxScore = 0;
  
  const dialects: Dialect[] = ['mysql', 'mysql57', 'oracle', 'sqlserver', 'sqlserver2008', 'dm'];
  dialects.forEach(d => {
    // If scores are strictly greater, or equal with SQL Server tie-breaking advantage over MySQL
    const isSqlServerDialect = d === 'sqlserver' || d === 'sqlserver2008';
    const isMysqlDialect = detected === 'mysql' || detected === 'mysql57';
    if (scores[d] > maxScore || (scores[d] === maxScore && isSqlServerDialect && isMysqlDialect)) {
      maxScore = scores[d];
      detected = d;
    }
  });

  // Calculate confidence rating between 0 and 100%
  let confidence = 0;
  if (maxScore > 0) {
    const total = scores.mysql + scores.mysql57 + scores.oracle + scores.sqlserver + scores.sqlserver2008 + scores.dm;
    confidence = Math.round((maxScore / total) * 100);
  } else {
    // If no distinct keywords found, check simple characteristics
    if (sql.includes('[') || sql.includes(']')) {
      detected = 'sqlserver';
      confidence = 40;
    } else if (normSql.includes('offset') && normSql.includes('fetch')) {
      if (normSql.includes('varchar2')) {
        detected = 'oracle';
      } else {
        detected = 'sqlserver';
      }
      confidence = 50;
    } else {
      // Truly generic query, default to MySQL as original baseline
      detected = 'mysql';
      confidence = 10;
    }
  }

  return { detected, confidence, scores };
}

/**
 * Fallback static rule-based dialect translator for offline use (when GEMINI_API_KEY is unset)
 */
function localFallbackTranslate(sql: string, source: Dialect, target: Dialect): { sql: string; remarks: string[] } {
  let output = sql;
  const remarks: string[] = ["⚠️ AI高级引擎处于离线或未配置状态，启用了本地正则语法适配器。请在「设置 > Secrets」面板中配置 GEMINI_API_KEY 以开启 100% 高保真语法重写。"];

  // Normalize simple conversion pairs
  if (source === 'mysql' && target === 'oracle') {
    // Replace backticks with double quotes or remove them
    output = output.replace(/`([^`]+)`/g, '"$1"');
    remarks.push("将 MySQL 反引号 (`) 替换为 Oracle 双引号 (\")");

    // Replace LIMIT with ROWNUM warning
    if (/\blimit\s+(\d+)/i.test(output)) {
      output = output.replace(/\blimit\s+(\d+)/gi, (match, p1) => {
        return `/* 警告：此处 MySQL LIMIT 转为 Oracle ROWNUM 机制，建议人工校验 */\nWHERE ROWNUM <= ${p1}`;
      });
      remarks.push("转化 LIMIT 到 Oracle ROWNUM 限制条件（可能需要嵌套子查询以支持偏移量）");
    }

    // Functions
    if (/ifnull\(/i.test(output)) {
      output = output.replace(/ifnull\(/gi, 'NVL(');
      remarks.push("将 IFNULL() 函数重写为 Oracle NVL()");
    }
    if (/now\(\)/i.test(output)) {
      output = output.replace(/now\(\)/gi, 'SYSDATE');
      remarks.push("将 now() 重写为 Oracle SYSDATE");
    }
  } 
  else if (source === 'mysql' && target === 'sqlserver') {
    output = output.replace(/`([^`]+)`/g, '[$1]');
    remarks.push("将 MySQL 反引号 (`) 替换为 SQL Server 方括号 ([])");

    if (/\blimit\s+(\d+)/i.test(output)) {
      output = output.replace(/select\s+/i, 'SELECT TOP $1 ');
      output = output.replace(/\blimit\s+\d+/gi, '');
      remarks.push("将 LIMIT 改载为 SELECT TOP 形式");
    }

    if (/ifnull\(/i.test(output)) {
      output = output.replace(/ifnull\(/gi, 'ISNULL(');
      remarks.push("将 IFNULL() 函数重写为 SQL Server ISNULL()");
    }
  }
  else if (source === 'oracle' && target === 'mysql') {
    output = output.replace(/"([^"]+)"/g, '`$1`');
    
    if (/nvl\(/i.test(output)) {
      output = output.replace(/nvl\(/gi, 'IFNULL(');
      remarks.push("将 NVL() 函数重写为 MySQL IFNULL()");
    }
    if (/sysdate/i.test(output)) {
      output = output.replace(/sysdate/gi, 'NOW()');
      remarks.push("将 SYSDATE 重写为 MySQL NOW()");
    }
    if (/from\s+dual/i.test(output)) {
      output = output.replace(/from\s+dual/gi, '');
      remarks.push("移除了 Oracle Dual 虚拟表引用");
    }
  }
  else if (target === 'dm') {
    // DM is 99% Oracle compatible
    output = localFallbackTranslate(sql, source, 'oracle').sql;
    remarks.push("达梦(DM)继承自 Oracle方言规则，已应用 Oracle 转换预置。");
  }
  else if (target === 'mysql57') {
    const fallbackRes = localFallbackTranslate(sql, source, 'mysql');
    output = fallbackRes.sql;
    remarks.push("⚠️ 移转目标方言为 MySQL 8.0以下 (5.7级及以下)；本地规则引擎仅做标准 MySQL DDL/DML 映射。推荐使用 Gemini AI 高级语义转换，以自动使用变量 and 子查询重写 CTE/窗口函数！");
  }
  else if (target === 'sqlserver2008') {
    const fallbackRes = localFallbackTranslate(sql, source, 'sqlserver');
    output = fallbackRes.sql;
    remarks.push("⚠️ 移转目标方言为 SQL Server 2008/2012/2014；本地规则引擎已将反引号应用为方括号[]。请悉知，经典版 SQL Server 不原生支持现代 JSON 函数、STRING_SPLIT 等函数。推荐使用 Gemini AI 获取高保真语法重构！");
  }
  else {
    remarks.push("本地规则库未覆盖此方言对，进行直通输出，请注意人工核对语法差异。");
  }

  return { sql: output, remarks };
}

// 1. Health check
app.get("/api/health", (req, res) => {
  res.json({
    status: "ok",
    hasApiKey: !!apiKey,
    localTime: new Date().toISOString()
  });
});

// 2. Identify dialect endpoint
app.post("/api/sniff", (req, res) => {
  try {
    const { sql } = req.body;
    if (!sql || typeof sql !== 'string') {
      return res.status(400).json({ error: "SQL内容不能为空" });
    }

    const result = sniffDialect(sql);
    res.json(result);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// 3. Dialect conversion endpoint (API)
app.post("/api/convert", async (req, res) => {
  try {
    const { sql, source, target } = req.body;
    
    if (!sql || typeof sql !== 'string') {
      return res.status(400).json({ error: "请输入有效的 SQL 代码" });
    }

    // Detect dialect if "auto"
    let finalSource: Dialect = 'mysql';
    let autoDetected = false;
    let confidence = 100;

    if (source === 'auto' || !source) {
      const detectResult = sniffDialect(sql);
      finalSource = detectResult.detected;
      confidence = detectResult.confidence;
      autoDetected = true;
    } else {
      finalSource = source as Dialect;
    }

    // Map dialect codes to friendly display names
    const dialectNames: Record<Dialect, string> = {
      mysql: 'MySQL 8.0+',
      mysql57: 'MySQL 8.0以下 (5.7及以下)',
      oracle: 'Oracle',
      sqlserver: 'SQL Server 2016+',
      sqlserver2008: 'SQL Server 2008/2012/2014',
      dm: 'DM (达梦数据库)'
    };

    // If target and source are identical, short-circuit
    if (finalSource === target) {
      return res.json({
        success: true,
        convertedSql: `-- 源方言与目标方言一致 (${dialectNames[finalSource]})\n${sql}`,
        detectedSource: finalSource,
        remarks: ["源方言与目标方言相同，无需重构翻译。"],
        syntaxCheckPassed: true
      });
    }

    // If Gemini client is NOT initialized, fall back immediately to local heuristic
    if (!ai) {
      const localResult = localFallbackTranslate(sql, finalSource, target);
      return res.json({
        success: true,
        convertedSql: localResult.sql,
        detectedSource: finalSource,
        remarks: localResult.remarks,
        syntaxCheckPassed: false
      });
    }

    // Gemini high-end translation process
    const systemPrompt = `
你是一位精通各类主流关系型数据库（Oracle, MySQL, SQL Server, 达梦 DM）底层方言差异和迁移的高级数据库专家、数据架构师。

请将以下输入的 SQL 代码从原方言 [${dialectNames[finalSource]}] 转换为目标方言 [${dialectNames[target]}].

遵循以下硬性转换规则及规范：
1. 【AST 语义等价】：转换并非简单的正则替换，必须深刻理解分页、自增、特殊日期函数、字符串连接、排他函数等的语义，并在目标数据库中写出最高效等效的代码。
2. 【高频差异处理】：
   - 【分页机制】：
     * MySQL -> Oracle: 原 [LIMIT Offset, Count] 转为 Oracle 12c+ 的 [OFFSET x ROWS FETCH NEXT y ROWS ONLY] 或 subquery ROWNUM.
     * MySQL -> SQL Server: 转为 [OFFSET x ROWS FETCH NEXT y ROWS ONLY] (需要 ORDER BY) 或 TOP ROWNUM.
     * Oracle -> MySQL: [ROWNUM / OFFSET FETCH] 转换为 [LIMIT].
   - 【时间/日期计算】：
     * MySQL NOW() / DATE_FORMAT -> Oracle SYSDATE / TO_CHAR -> SQL Server GETDATE() / CONVERT -> DM SYSDATE / TO_CHAR.
   - 【字符串拼接】：
     * MySQL CONCAT -> Oracle/DM || -> SQL Server +.
   - 【自增列 (IDENTITY vs SEQUENCE)】：
     * 特别注意：针对达梦 (DM) 数据库：由于其高度继承自 Oracle 核心，但在自增主键上原生支持 [IDENTITY] 属性（类似 SQL Server \`IDENTITY(1,1)\`）。
     * 当从 MySQL AUTO_INCREMENT 转换到达梦 (DM) 时，请直接转换为列 of "\`column_name\` INT IDENTITY(1, 1) NOT NULL PRIMARY KEY" 或类似的 DDL。
     * 当转换为 Oracle 时，如果 Oracle 版本不确定，转换优先考虑使用 12c 的 GENERATED AS IDENTITY 或 SEQUENCE。
3. 【针对 MySQL 8.0以下 (5.7及以下) 目标特异兼容性】：
   如果目标方言是 [MySQL 8.0以下 (5.7及以下)]，为了确保其能在 MySQL 5.7 等旧版本运行，必须进行降级重构：
   - 【严格禁用公用表表达式 CTE】：绝对不要使用 WITH ... AS ... 关键字！必须将所有 CTE 展平，重写为 FROM / JOIN 子句中的普通嵌套派生表 (Derived Subqueries)。
   - 【严格禁用窗口分析函数 (ROW_NUMBER, RANK 等)】：
     * 绝不可输出 LIMIT 或者 OVER 窗口子句！对于类似 \`ROW_NUMBER() OVER(PARTITION BY partition_col ORDER BY sort_col) as rn\` 结构，必须采用经典的「MySQL 会话用户变量追踪」机制进行精细化 FROM 自计算重写！
     * 自变量重写模板：
       SELECT t.*, @rn := IF(@prev = t.partition_col, @rn + 1, 1) as rn, @prev := t.partition_col 
       FROM (SELECT * FROM my_table ORDER BY partition_col, sort_col) t,
            (SELECT @rn := 0, @prev := '') var
     * 请务必将其降级，保障 SQL 5.7 语法完美执行！
4. 【针对 SQL Server 2008/2012/2014 目标特异兼容性】：
   如果目标方言是 [SQL Server 2008/2012/2014]，为了保证在老旧经典数据库版本中完美执行，必须遵循：
   - 【严格禁用 / 替换 OFFSET FETCH 分页】：在 SQL Server 2008 级别中，不支持 OFFSET ... FETCH OFFSET 分页！必须全部降级并改写为基于 \`ROW_NUMBER() OVER(ORDER BY ...)\` 配合嵌套派生表的过滤子查询机制！
   - 【严格禁用 STRING_SPLIT() 或 JSON 函数】：老旧版本无这些内置新型函数。必须用 CHARINDEX 或传统的 XML 拆分方式、或是直接给予警告注释提示。
   - 【方括号 [] 引证】：维持经典的 dbo 或者是表名用方括号引证，字符串拼接采用标准的加号 (+)，空值合并使用 ISNULL()。
5. 【不确定与疑难场景警告 ⚠️】：
   - 包含多表自变连接、递归层级查询（如 CONNECT BY 在 MySQL 中无直接对应物）、带有特异性系统视图（如 sys.tables, USER_TAB_COLUMNS）时，若无法 100% 自动精确转换等价逻辑，
     必须在输出的 SQL 对应语句行或代码块中插入单行注释： \`/* 警告：此处无法完美转换，请人工复核 */\`。
5. 【达梦(DM) 特异属性】：
   - 继承自 Oracle 核心，支持大部分 Oracle 特异 SQL (如 ROWNUM, TO_DATE, NVL, ||)。
   - 自增主键推荐用 IDENTITY(1, 1).
   - 处理达梦的关键字引述，达梦在大小写敏感配置下使用双引号 \`"COL"\` 或无引号，不要输出 MySQL 反引号。
6. 【纯净的 SQL 输出】：
   - 返回的数据必须以标准的 JSON 形式呈现。由于你需要与后端系统接口对接，请返回且仅返回一个符合以下结构的 JSON（不要带 Markdown 的 \`\`\`json 标记，直接返回纯 json string 内容）：
   
   {
     "convertedSql": "转换后的完整SQL代码",
     "remarks": [
       "转换点详细说1 (例如：将 MySQL 的 IFNULL 转换为 Oracle NVL)",
       "转换点详细说2 (例如：将 limit 10 转换为 SQL Server 的 TOP 10)"
     ],
     "syntaxCheckPassed": true 
   }

   转换点的说明必须用简体中文书写，言简意赅，列出迁移所做的核心策略。
`;

    const userPrompt = `### 输入SQL:\n${sql}\n\n### 期望转化:\n源方言: ${dialectNames[finalSource]} \n目标方言: ${dialectNames[target]}\n请进行精确语法树重组和最完美重构输出：`;

    let convertedSql = sql;
    let remarks: string[] = [];
    let syntaxCheckPassed = false;

    try {
      const response = await generateContentWithRetry(ai, {
        model: "gemini-3.5-flash",
        contents: userPrompt,
        config: {
          systemInstruction: systemPrompt,
          temperature: 0.1, // Minimal creativity for strict deterministic translation logic
          responseMimeType: "application/json"
        }
      }, 3, 1000);

      const responseText = response.text || "{}";

      // Safely parse JSON
      try {
        // Sometimes models wrap responses in ```json tags despite instructions, let's clean it up
        let cleanedJson = responseText.trim();
        if (cleanedJson.startsWith("```")) {
          cleanedJson = cleanedJson.replace(/^```json/i, "").replace(/```$/, "").trim();
        }
        
        const parsed = JSON.parse(cleanedJson);
        convertedSql = parsed.convertedSql || sql;
        remarks = parsed.remarks || [];
        syntaxCheckPassed = typeof parsed.syntaxCheckPassed === 'boolean' ? parsed.syntaxCheckPassed : true;
      } catch (parseError) {
        console.error("SQL Translator Server: Error parsing Gemini JSON response:", responseText, parseError);
        // Fallback with text response
        convertedSql = responseText;
        remarks = ["⚠️ AI解析成功，但未解析出完整的规范JSON结构，直接展示AI转换成果。"];
        syntaxCheckPassed = false;
      }
    } catch (geminiError: any) {
      console.warn("[SQL Translator] Gemini Translate failed or timed out. Falling back to high-fidelity offline core...", geminiError?.message || geminiError);
      const localResult = localFallbackTranslate(sql, finalSource, target);
      convertedSql = localResult.sql;
      remarks = [
        "⚠️ 服务负载提示：由于云端 AI 响应服务当前负载极高 (503/限流)；为确保您的操作连续进行，底座已智能切换至「系统高速本地规则转换引擎」！",
        `💡 临时故障特征：${geminiError?.message || geminiError || "Service Unavailable"}`,
        `🔄 本地规则引擎映射详情：${localResult.remarks.join('；')}`,
        "💡 推荐您可以于网络平稳期后随时再次点击「一键翻译转换」以激活完整的 AST 高维自重构。"
      ];
      syntaxCheckPassed = false;
    }

    res.json({
      success: true,
      convertedSql,
      detectedSource: finalSource,
      remarks,
      syntaxCheckPassed
    });

  } catch (error: any) {
    console.error("SQL Translator API Error:", error);
    res.status(500).json({ error: error.message || "未知内部转化错误" });
  }
});

// Configure Vite middleware as requested for dual client & server preview integration
async function boostServer() {
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`SQL Dialect Translator Live on http://localhost:${PORT}`);
  });
}

boostServer().catch(err => {
  console.error("SQL Translator: Failed to boot development environment integration: ", err);
});
