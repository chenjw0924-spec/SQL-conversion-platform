/**
 * SQL 跨方言智能转换平台 - Web 客户端
 */

import React, { useState, useEffect, useRef } from "react";
import { 
  Database, 
  ArrowRightLeft, 
  Sparkles, 
  Play, 
  Copy, 
  Check, 
  Download, 
  RefreshCw, 
  HelpCircle, 
  AlertTriangle, 
  CheckCircle2, 
  Info, 
  ChevronRight, 
  BookOpen,
  Coffee,
  CheckCircle,
  Upload,
  Trash2,
  AlignLeft,
  FileText,
  FilePlus,
  ClipboardPaste,
  History,
  Save,
  RotateCcw,
  X,
  ChevronDown,
  Layers,
  Eye
} from "lucide-react";
import { motion, AnimatePresence } from "motion/react";
import Editor from "@monaco-editor/react";
import { driver } from "driver.js";
import "driver.js/dist/driver.css";
import { format } from "sql-formatter";

import { Dialect, SqlExample, SqlHistoryItem } from "./types";
import { SQL_EXAMPLES, DIALECT_INFOS } from "./data";

export default function App() {
  // Input & Output states
  const [sqlInput, setSqlInput] = useState<string>(SQL_EXAMPLES[0].sql);
  const [sourceDialect, setSourceDialect] = useState<'auto' | Dialect>('auto');
  const [detectedDialect, setDetectedDialect] = useState<Dialect>('mysql');
  const [detectConfidence, setDetectConfidence] = useState<number>(100);
  const [targetDialect, setTargetDialect] = useState<Dialect>('oracle');
  const [convertedSql, setConvertedSql] = useState<string>("");
  const [remarks, setRemarks] = useState<string[]>([]);
  
  // Status states
  const [converting, setConverting] = useState<boolean>(false);
  const [syntaxCheckPassed, setSyntaxCheckPassed] = useState<boolean>(true);
  const [serverStatus, setServerStatus] = useState<{ status: string; hasApiKey: boolean } | null>(null);
  const [copySuccess, setCopySuccess] = useState<boolean>(false);
  const [autoSensing, setAutoSensing] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // New features states: auto-format, upload, dragging
  const [autoFormatOnSensing, setAutoFormatOnSensing] = useState<boolean>(false);
  const [isDragging, setIsDragging] = useState<boolean>(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const appendFileInputRef = useRef<HTMLInputElement>(null);

  // Version History states
  const [history, setHistory] = useState<SqlHistoryItem[]>([]);
  const [showHistory, setShowHistory] = useState<boolean>(false);
  const [expandedHistoryId, setExpandedHistoryId] = useState<string | null>(null);
  const [successToast, setSuccessToast] = useState<string | null>(null);

  // Load history from localStorage
  useEffect(() => {
    const stored = localStorage.getItem("sql_translator_history");
    if (stored) {
      try {
        setHistory(JSON.parse(stored));
      } catch (err) {
        console.error("Failed to parse history from localStorage", err);
      }
    }
  }, []);

  const showToastMsg = (msg: string) => {
    setSuccessToast(msg);
    setTimeout(() => {
      setSuccessToast(null);
    }, 3500);
  };

  // Add history item with complete state snapshot
  const addHistoryItem = (
    type: 'import' | 'convert' | 'manual', 
    fileName?: string,
    customSource?: string,
    customConverted?: string,
    customSourceDialect?: 'auto' | Dialect,
    customDetectedDialect?: Dialect,
    customTargetDialect?: Dialect,
    customRemarks?: string[],
    customSyntaxCheckPassed?: boolean
  ) => {
    const now = new Date();
    const pad = (num: number) => String(num).padStart(2, '0');
    const timestamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;
    
    const activeSource = customSource !== undefined ? customSource : sqlInput;
    const activeConverted = customConverted !== undefined ? customConverted : convertedSql;
    const activeSourceDialect = customSourceDialect !== undefined ? customSourceDialect : sourceDialect;
    const activeDetectedDialect = customDetectedDialect !== undefined ? customDetectedDialect : detectedDialect;
    const activeTargetDialect = customTargetDialect !== undefined ? customTargetDialect : targetDialect;
    const activeRemarks = customRemarks !== undefined ? customRemarks : remarks;
    const activeSyntaxCheckPassed = customSyntaxCheckPassed !== undefined ? customSyntaxCheckPassed : syntaxCheckPassed;

    const newItem: SqlHistoryItem = {
      id: "sh-" + Math.random().toString(36).substring(2, 11),
      timestamp,
      type,
      fileName,
      sourceSql: activeSource,
      convertedSql: activeConverted || undefined,
      sourceDialect: activeSourceDialect,
      detectedDialect: activeDetectedDialect,
      targetDialect: activeTargetDialect,
      remarks: activeRemarks,
      syntaxCheckPassed: activeSyntaxCheckPassed
    };

    setHistory((prevHistory) => {
      const updated = [newItem, ...prevHistory].slice(0, 30);
      localStorage.setItem("sql_translator_history", JSON.stringify(updated));
      return updated;
    });
  };

  const rollbackToHistoryItem = (item: SqlHistoryItem) => {
    setSqlInput(item.sourceSql);
    setSourceDialect(item.sourceDialect);
    if (item.detectedDialect) {
      setDetectedDialect(item.detectedDialect);
    }
    setTargetDialect(item.targetDialect);
    setConvertedSql(item.convertedSql || "");
    setRemarks(item.remarks || []);
    setSyntaxCheckPassed(item.syntaxCheckPassed);
    
    showToastMsg(`已回滚至[${item.timestamp}] ${item.type === 'import' ? '本地导入' : item.type === 'convert' ? '方言重组' : '自建快照'}版本`);
  };

  const deleteHistoryItem = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setHistory((prev) => {
      const updated = prev.filter(item => item.id !== id);
      localStorage.setItem("sql_translator_history", JSON.stringify(updated));
      return updated;
    });
    showToastMsg("历史版本已成功删除");
    if (expandedHistoryId === id) {
      setExpandedHistoryId(null);
    }
  };

  const clearAllHistory = () => {
    if (window.confirm("确定要清空全部本地历史版本记录吗？此操作无法撤销。")) {
      setHistory([]);
      localStorage.setItem("sql_translator_history", "[]");
      setExpandedHistoryId(null);
      showToastMsg("所有历史备份已全部清空");
    }
  };

  // Load backend status on mount
  useEffect(() => {
    fetch("/api/health")
      .then((res) => res.json())
      .then((data) => {
        setServerStatus({ status: data.status, hasApiKey: data.hasApiKey });
      })
      .catch((err) => {
        console.error("未能获取服务器状态，启用本地引擎:", err);
        setServerStatus({ status: "offline", hasApiKey: false });
      });
  }, []);

  // Format the input SQL based on current or specified dialect
  const handleFormatInput = (dialectOverride?: Dialect) => {
    const currentDialect = dialectOverride || (sourceDialect === 'auto' ? detectedDialect : sourceDialect);
    if (!sqlInput.trim()) return;

    try {
      const langMap: Record<Dialect, string> = {
        mysql: 'mysql',
        mysql57: 'mysql',
        sqlserver: 'tsql',
        sqlserver2008: 'tsql',
        oracle: 'plsql',
        dm: 'plsql'
      };
      
      const formatted = format(sqlInput, {
        language: langMap[currentDialect] || 'mysql',
        keywordCase: 'upper',
        tabWidth: 2,
        useTabs: false,
      });
      setSqlInput(formatted);
    } catch (err) {
      console.warn("SQL Formatting error:", err);
    }
  };

  // Sniff source dialect whenever the sql changes and sourceDialect is 'auto'
  useEffect(() => {
    if (sourceDialect !== 'auto') return;

    const delayDebounce = setTimeout(() => {
      if (!sqlInput.trim()) return;
      setAutoSensing(true);
      fetch("/api/sniff", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sql: sqlInput })
      })
        .then((res) => res.json())
        .then((data) => {
          if (data.detected) {
            setDetectedDialect(data.detected);
            setDetectConfidence(data.confidence);

            // Auto format after sniff if option is checked
            if (autoFormatOnSensing) {
              try {
                const langMap: Record<Dialect, string> = {
                  mysql: 'mysql',
                  mysql57: 'mysql',
                  sqlserver: 'tsql',
                  sqlserver2008: 'tsql',
                  oracle: 'plsql',
                  dm: 'plsql'
                };
                const formatted = format(sqlInput, {
                  language: langMap[data.detected] || 'mysql',
                  keywordCase: 'upper',
                  tabWidth: 2,
                  useTabs: false,
                });
                setSqlInput(formatted);
              } catch (fmtErr) {
                console.warn("Auto formatting failed:", fmtErr);
              }
            }
          }
        })
        .catch((err) => console.error("自动嗅探失败", err))
        .finally(() => setAutoSensing(false));
    }, 450); // 450ms debounce

    return () => clearTimeout(delayDebounce);
  }, [sqlInput, sourceDialect, autoFormatOnSensing]);

  // File loading/processing helpers
  const handleFileImport = (e: React.ChangeEvent<HTMLInputElement>, appendMode: boolean) => {
    const files = e.target.files;
    if (files && files.length > 0) {
      readAndSetFile(files[0], appendMode);
    }
  };

  const readAndSetFile = (file: File, appendMode: boolean) => {
    const reader = new FileReader();
    reader.onload = (event) => {
      const content = event.target?.result as string;
      if (content) {
        if (appendMode) {
          setSqlInput((prev) => {
            const finalSql = prev ? prev + "\n" + content : content;
            addHistoryItem('import', `追加:${file.name}`, finalSql, "");
            return finalSql;
          });
          setErrorMsg(`已成功追加拓展文件「${file.name}」到编辑区底部`);
        } else {
          setSqlInput(content);
          addHistoryItem('import', file.name, content, "");
          setErrorMsg(`已成功覆盖载入文件「${file.name}」`);
        }
      }
    };
    reader.readAsText(file);
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(true);
  };

  const handleDragLeave = () => {
    setIsDragging(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    const files = e.dataTransfer.files;
    if (files && files.length > 0) {
      // Overwrite by default on drag and drop
      readAndSetFile(files[0], false);
    }
  };

  // Execute Translation
  const handleConvert = async () => {
    if (!sqlInput.trim()) {
      setErrorMsg("请输入要进行转换的 SQL 代码");
      return;
    }
    setErrorMsg(null);
    setConverting(true);

    try {
      const response = await fetch("/api/convert", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sql: sqlInput,
          source: sourceDialect === 'auto' ? 'auto' : sourceDialect,
          target: targetDialect
        })
      });

      if (!response.ok) {
        throw new Error("后端服务请求失败，请稍后重试");
      }

      const data = await response.json();
      if (data.success) {
        setConvertedSql(data.convertedSql);
        setRemarks(data.remarks);
        setSyntaxCheckPassed(data.syntaxCheckPassed);
        const activeDetected = sourceDialect === 'auto' ? data.detectedSource : detectedDialect;
        if (sourceDialect === 'auto') {
          setDetectedDialect(data.detectedSource);
        }
        // Save successfully translated SQL snapshot to history
        addHistoryItem(
          'convert',
          undefined,
          sqlInput,
          data.convertedSql,
          sourceDialect,
          activeDetected,
          targetDialect,
          data.remarks,
          data.syntaxCheckPassed
        );
      } else {
        throw new Error(data.error || "发生了未知合并错误");
      }
    } catch (err: any) {
      setErrorMsg(err.message || "服务通信故障，转换未成功");
      // Fallback local visual layout
      setConvertedSql(`/* 转换发生异常，请检查后端状态。异常信息：${err.message} */\n\n${sqlInput}`);
      setRemarks(["⚠️ 网络不可达或未开启 API 密钥，页面采用了临时回退副本。"]);
      setSyntaxCheckPassed(false);
    } finally {
      setConverting(false);
    }
  };

  // Onboarding driver.js installation steps
  const initTour = () => {
    const d = driver({
      showProgress: true,
      nextBtnText: "下一步",
      prevBtnText: "上一步",
      doneBtnText: "开启转换",
      allowClose: true,
      steps: [
        {
          element: "#welcome-card",
          popover: {
            title: "🌟 欢迎使用 SQL 智能方言重构转换平台",
            description: "这是一个针对大型微服务与数据湖迁移设计的专家级数据库方言转换平台，支持双向任意翻译。",
            side: "bottom",
            align: "start"
          }
        },
        {
          element: "#sql-editor-container",
          popover: {
            title: "1. 源码 SQL 输入区",
            description: "在这里粘贴您需要适配的 SQL DDL, DML 或是复杂的存储过程与带有递归、分页、窗口函数的 SQL 子查询。",
            side: "top"
          }
        },
        {
          element: "#presets-box",
          popover: {
            title: "💡 中文高频异构模板",
            description: "我们在左侧底层为您配备了『大数量分页』、『时间偏置公式』、『自增主键映射』等典型异构场景示例，一键载入开箱即用。",
            side: "right"
          }
        },
        {
          element: "#source-detect-badge",
          popover: {
            title: "🔍 特征嗅探与源数据库判断",
            description: "平台支持完美的「无感自动嗅探」。我们会基于正则与特征词检索引擎自动辨识您输入的数据库方言类型，您也可以手动干预选择。",
            side: "bottom"
          }
        },
        {
          element: "#target-dialect-selector",
          popover: {
            title: "🎯 目标方言选择器",
            description: "在这里选择您打算持久化或适配的目标数据库类型。深度整合了达梦(DM)的 IDENTITY 特有属性与高频翻译逻辑。",
            side: "bottom"
          }
        },
        {
          element: "#convert-button",
          popover: {
            title: "⚡ 一键方言 AST 重构",
            description: "点击此按钮，平台将触发高维 AST（抽象语法树）语义映射，在云端快速生成语法等价的目标 SQL，并将高危节点完美用 /* 警告 */ 注释指出。",
            side: "top"
          }
        },
        {
          element: "#converted-output-container",
          popover: {
            title: "📖 目标输出与转换明细",
            description: "转换完成后，这里会展示最终的 SQL，并且输出核心差异点的对比分析日志（如 LIMIT 与 ROWNUM 的转化关系）。",
            side: "top"
          }
        }
      ]
    });
    d.drive();
  };

  // Launch initial tour on load if not viewed
  useEffect(() => {
    const hasSeen = localStorage.getItem("sql_dialect_translator_tour_done");
    if (!hasSeen) {
      setTimeout(() => {
        initTour();
        localStorage.setItem("sql_dialect_translator_tour_done", "true");
      }, 1500);
    }
  }, []);

  // Copy Output to Clipboard
  const handleCopy = () => {
    if (!convertedSql) return;
    navigator.clipboard.writeText(convertedSql);
    setCopySuccess(true);
    setTimeout(() => setCopySuccess(false), 2000);
  };

  // Download converted SQL
  const handleDownload = () => {
    if (!convertedSql) return;
    const blob = new Blob([convertedSql], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `converted_sql_to_${targetDialect}.sql`;
    link.click();
    URL.revokeObjectURL(url);
  };

  // Quick preset loading
  const loadPreset = (item: SqlExample) => {
    setSqlInput(item.sql);
    setSourceDialect(item.source);
    // Auto shift target to another dialect so they don't overlap
    if (item.source === 'mysql') {
      setTargetDialect('oracle');
    } else {
      setTargetDialect('mysql');
    }
  };

  // Compute active target details
  const activeTargetInfo = DIALECT_INFOS[targetDialect];
  const activeSourceInfo = DIALECT_INFOS[sourceDialect === 'auto' ? detectedDialect : sourceDialect];

  // Check if converted sql contains warning
  const containsWarnings = convertedSql && convertedSql.includes("警告：");

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col antialiased">
      {/* BRANDING TOP NAVBAR */}
      <header className="bg-white border-b border-gray-200 sticky top-0 z-40 px-6 py-4 shadow-xs">
        <div className="max-w-7xl mx-auto flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="p-2.5 bg-[#3B82F6]/10 rounded-xl text-[#3B82F6] shadow-inner">
              <Database className="w-6.5 h-6.5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-xl font-bold text-gray-900 tracking-tight font-display">
                  SQL 跨方言智能转换平台
                </h1>
                <span className="text-[10px] bg-[#3B82F6]/10 text-[#3B82F6] font-medium px-2 py-0.5 rounded-full uppercase tracking-wider font-mono">
                  Enterprise v2.0
                </span>
              </div>
              <p className="text-xs text-[#6B7280]">
                资深架构专家级多数据库 SQL 语法结构等价转换与迁移重构底座
              </p>
            </div>
          </div>

          <div className="flex items-center flex-wrap gap-3">
            {/* SERVER STATUS INDICATOR */}
            <div className="flex items-center gap-2 bg-slate-100 hover:bg-slate-200/80 transition-all rounded-full px-3 py-1.5 text-xs">
              <span className={`w-2 h-2 rounded-full ${serverStatus?.hasApiKey ? "bg-emerald-500 animate-pulse" : "bg-amber-500"}`} />
              <span className="text-gray-600 font-medium">
                AI 专家重构引擎: {serverStatus?.hasApiKey ? "已连接" : "本地规则回退模式"}
              </span>
              {!serverStatus?.hasApiKey && (
                <span className="text-[10px] text-amber-600 bg-amber-50 px-1.5 py-0.5 rounded">
                  未配密钥
                </span>
              )}
            </div>

            <button
              onClick={() => setShowHistory(true)}
              className="relative flex items-center gap-1.5 bg-slate-100 hover:bg-slate-200 text-gray-700 px-3.5 py-1.5 rounded-full text-xs font-semibold transition cursor-pointer"
              title="查看近期自动保存或人工录入的历史代码快照，可随时恢复及对比"
            >
              <History className="w-4 h-4 text-emerald-600" />
              <span>版本历史</span>
              {history.length > 0 && (
                <span className="bg-rose-500 text-white font-bold text-[9px] px-1.5 py-0.5 rounded-full leading-tight">
                  {history.length}
                </span>
              )}
            </button>

            <button
              onClick={initTour}
              className="flex items-center gap-1.5 bg-slate-100 hover:bg-slate-200 text-gray-700 px-3.5 py-1.5 rounded-full text-xs font-semibold transition"
              id="welcome-card"
            >
              <HelpCircle className="w-4 h-4 text-[#3B82F6]" />
              新手导航
            </button>
          </div>
        </div>
      </header>

      {/* DETAILED DIALECT CONVERSION BANNER INFO */}
      <div className="max-w-7xl w-full mx-auto px-6 pt-6">
        <div className="bg-gradient-to-r from-blue-500 via-sky-600 to-[#1E40AF] rounded-2xl p-6 text-white shadow-xl relative overflow-hidden">
          <div className="absolute right-0 bottom-0 opacity-10 pointer-events-none transform translate-y-6 translate-x-6">
            <Database className="w-80 h-80" />
          </div>
          <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-6">
            <div className="max-w-3xl">
              <span className="bg-white/20 text-white font-semibold text-[11px] px-2.5 py-1 rounded-full uppercase tracking-wider inline-flex items-center gap-1 mb-3">
                <Sparkles className="w-3.5 h-3.5 text-amber-300" />
                AST-BASED AI PARSER ENGINE
              </span>
              <h2 className="text-2xl font-bold tracking-tight mb-2 font-display">
                多源数据库双向、任意高保真重构
              </h2>
              <p className="text-sm text-sky-100 leading-relaxed">
                平台内采用特征因子引擎自动研判源 SQL 的方言特性，无需繁琐人工标记。深度匹配 
                <strong className="text-amber-200 font-semibold font-mono"> MySQL、Oracle、SQL Server、达梦(DM) </strong>
                之间的各类极其复杂的日期偏量、合并拼接、IDENTITY 自增及大批量行分页性能级语法。
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* WORKSPACE AREA */}
      <main className="max-w-7xl w-full mx-auto px-6 py-6 flex-1 grid grid-cols-1 lg:grid-cols-12 gap-6">
        
        {/* LEFT WORKSPACE: INPUT (8 cols on large, full on small) */}
        <section className="lg:col-span-6 flex flex-col gap-6" id="sql-input-section">
          
          <div 
            className={`bg-white rounded-2xl border ${isDragging ? "border-dashed border-blue-500 bg-blue-50/20" : "border-[#E5E7EB]"} shadow-xs flex flex-col overflow-hidden transition-all duration-200`}
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop}
          >
            {/* PANEL HEADER */}
            <div className="bg-slate-50 border-b border-[#E5E7EB] px-5 py-3.5 flex items-center justify-between flex-wrap gap-2">
              <div className="flex items-center gap-2">
                <span className="w-3 h-3 rounded-full bg-[#3B82F6]" />
                <h3 className="text-sm font-semibold text-gray-900">源代码 SQL 输入区 (Source)</h3>
              </div>

              {/* AUTOMATIC / MANUAL SELECTOR */}
              <div className="flex items-center bg-white border border-[#E5E7EB] rounded-lg p-0.5 shadow-2xs">
                <button
                  onClick={() => setSourceDialect('auto')}
                  className={`px-2.5 py-1 text-xs rounded-md font-medium transition ${sourceDialect === 'auto' ? "bg-[#3B82F6] text-white shadow-xs" : "text-gray-500 hover:text-gray-800"}`}
                >
                  自动特征嗅探
                </button>
                <select
                  value={sourceDialect === 'auto' ? 'auto' : sourceDialect}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (val === 'auto') {
                      setSourceDialect('auto');
                    } else {
                      setSourceDialect(val as Dialect);
                    }
                  }}
                  className={`text-xs font-semibold px-2 py-1 rounded border-0 focus:ring-0 ${sourceDialect !== 'auto' ? "bg-[#1E40AF] text-[#FFFFFF]" : "text-gray-600 bg-transparent"}`}
                >
                  {sourceDialect === 'auto' && <option value="auto">手动干预指定...</option>}
                  <option value="mysql">MySQL 8.0+</option>
                  <option value="mysql57">MySQL 8.0以下 (5.7及以下)</option>
                  <option value="oracle">Oracle</option>
                  <option value="sqlserver">SQL Server 2016+</option>
                  <option value="sqlserver2008">SQL Server 2008-2014</option>
                  <option value="dm">达梦数据库 (DM)</option>
                </select>
              </div>
            </div>

            {/* ACTION TOOLBAR: FILE UPLOADS, EXPANSED APPENDS & FORMAT ACTIONS */}
            <div className="px-5 py-3 bg-gray-50/60 border-b border-[#E5E7EB] flex items-center justify-between flex-wrap gap-3">
              <div className="flex items-center gap-2 flex-wrap">
                {/* File picker triggers */}
                <input 
                  type="file" 
                  ref={fileInputRef} 
                  onChange={(e) => handleFileImport(e, false)} 
                  className="hidden" 
                  accept=".sql,.txt,.json,*"
                />
                <input 
                  type="file" 
                  ref={appendFileInputRef} 
                  onChange={(e) => handleFileImport(e, true)} 
                  className="hidden" 
                  accept=".sql,.txt,.json,*"
                />
                
                <button
                  onClick={() => fileInputRef.current?.click()}
                  className="flex items-center gap-1.5 text-xs text-[#FFFFFF] bg-[#3B82F6] hover:bg-[#2563EB] px-3 py-1.5 rounded-lg font-medium transition shadow-sm cursor-pointer"
                  title="上传本地脚本并替换输入区内容"
                >
                  <Upload className="w-3.5 h-3.5" />
                  导入文件 (覆盖)
                </button>
                
                <button
                  onClick={() => appendFileInputRef.current?.click()}
                  className="flex items-center gap-1.5 text-xs text-gray-700 bg-[#FFFFFF] hover:bg-gray-100 border border-gray-200 px-3 py-1.5 rounded-lg font-medium transition shadow-2xs cursor-pointer"
                  title="从本地选择一个新 SQL 脚本，追加拓展到当前内容的底部"
                >
                  <FilePlus className="w-3.5 h-3.5 text-emerald-600" />
                  追加拓展 (手工追加)
                </button>
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                {/* MANUAL FORMAT BUTTON */}
                <button
                  onClick={() => handleFormatInput()}
                  className="flex items-center gap-1.5 text-xs text-[#1E40AF] hover:text-[#1E40AF]/90 bg-blue-50 hover:bg-blue-100/85 px-3 py-1.5 rounded-lg font-semibold transition cursor-pointer"
                  title="立即将当前编辑器内的 SQL 进行格式化美化"
                >
                  <AlignLeft className="w-3.5 h-3.5" />
                  格式化
                </button>

                {/* SAVE SNAPSHOT BUTTON */}
                <button
                  onClick={() => {
                    addHistoryItem('manual', '手动快照');
                    showToastMsg("当前代码及重构状态已成功保存为历史版本！");
                  }}
                  className="flex items-center gap-1.5 text-xs text-emerald-800 hover:text-emerald-950 bg-emerald-50 hover:bg-emerald-100 px-3 py-1.5 rounded-lg font-semibold transition cursor-pointer"
                  title="保存当前配置与编辑器脚本快照，方便以后随时一键恢复"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>存快照</span>
                </button>

                {/* AUTOMATIC FORMATTING TOGGLE */}
                <label className="flex items-center gap-2 cursor-pointer text-xs select-none bg-slate-100 hover:bg-slate-200/80 px-2.5 py-1.5 rounded-lg transition text-gray-700">
                  <input
                    type="checkbox"
                    checked={autoFormatOnSensing}
                    onChange={(e) => setAutoFormatOnSensing(e.target.checked)}
                    className="rounded border-gray-300 text-[#3B82F6] focus:ring-[#3B82F6] w-3.5 h-3.5"
                  />
                  <span>嗅探后自动格式化</span>
                </label>

                {/* CLEAR BUTTON */}
                <button
                  onClick={() => {
                    setSqlInput("");
                    setErrorMsg("输入区已清空");
                  }}
                  className="p-1.5 text-gray-400 hover:text-red-500 hover:bg-red-50 rounded-lg transition cursor-pointer"
                  title="一键清空输入区"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* DETECTION DISPLAY ALERT BANNER */}
            <div className="px-5 py-2.5 bg-[#3B82F6]/5 border-b border-[#E5E7EB] flex items-center justify-between text-xs">
              <div className="flex items-center gap-1.5" id="source-detect-badge">
                <Database className="w-4 h-4 text-[#3B82F6]" />
                <span className="text-gray-600 font-medium">分析源端方言：</span>
                {sourceDialect === 'auto' ? (
                  <div className="flex items-center gap-1.5">
                    <span className="bg-[#3B82F6]/10 text-[#3B82F6] px-2 py-0.5 rounded-full font-bold uppercase tracking-wider font-mono">
                      {detectedDialect === 'mysql' && 'MySQL'}
                      {detectedDialect === 'oracle' && 'Oracle'}
                      {detectedDialect === 'sqlserver' && 'SQL Server'}
                      {detectedDialect === 'dm' && 'DM (达梦)'}
                    </span>
                    {autoSensing ? (
                      <span className="text-[#6B7280] flex items-center gap-1 animate-pulse">
                        <RefreshCw className="w-3 h-3 animate-spin text-[#3B82F6]" />
                        特征重新研判中...
                      </span>
                    ) : (
                      <span className="text-gray-500 font-medium">
                        (智能研判置信度: <strong className="text-emerald-600">{detectConfidence}%</strong>)
                      </span>
                    )}
                  </div>
                ) : (
                  <span className="bg-indigo-100 text-[#1E40AF] px-2.5 py-0.5 rounded-full font-bold">
                    已人工锁死为: {
                      sourceDialect === 'mysql' ? 'MySQL' :
                      sourceDialect === 'oracle' ? 'Oracle' :
                      sourceDialect === 'sqlserver' ? 'SQL Server' : '达梦 (DM)'
                    }
                  </span>
                )}
              </div>

              <div className="flex items-center gap-1 text-[#6B7280] font-mono text-[10px]">
                <span>UTF-8编码</span>
              </div>
            </div>

            {/* MONACO EDITOR CONTAINER WITH DRAG OVERLAY */}
            <div className="relative flex-1" id="sql-editor-container" style={{ minHeight: "380px" }}>
              <Editor
                height="380px"
                language="sql"
                value={sqlInput}
                onChange={(val) => setSqlInput(val || "")}
                theme="vs-light"
                options={{
                  minimap: { enabled: false },
                  fontSize: 13,
                  fontFamily: 'var(--font-mono)',
                  automaticLayout: true,
                  lineNumbers: 'on',
                  wordWrap: 'on',
                  scrollBeyondLastLine: false,
                  cursorBlinking: 'smooth',
                  padding: { top: 12, bottom: 12 }
                }}
              />
              
              <AnimatePresence>
                {isDragging && (
                  <motion.div 
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    className="absolute inset-0 bg-[#3B82F6]/90 backdrop-blur-xs flex flex-col items-center justify-center text-white z-50 pointer-events-none"
                  >
                    <div className="p-5 bg-white/10 rounded-2xl border-2 border-dashed border-white/50 flex flex-col items-center gap-3 text-center mx-4">
                      <Upload className="w-10 h-10 animate-bounce" />
                      <p className="text-sm font-semibold tracking-wider">释放鼠标立即覆盖并载入 SQL 脚本内容</p>
                      <p className="text-[11px] text-blue-100">支持拖拽 .sql, .txt 或任意源文本文件</p>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            {/* BAR COMPLEMENT */}
            <div className="bg-slate-50 border-t border-[#E5E7EB] px-5 py-3 flex items-center justify-between text-xs text-[#6B7280]">
              <span className="flex items-center gap-1">
                <Info className="w-3.5 h-3.5 text-[#3B82F6]" />
                输入区支持随时复制(Ctrl+C)与人工粘贴(Ctrl+V)更改。
              </span>
              <span>
                总长度: <strong className="text-gray-800 font-mono">{sqlInput.length}</strong> 字符
              </span>
            </div>
          </div>

          {/* SAMPLES ROW PANEL */}
          <div className="bg-white rounded-2xl border border-[#E5E7EB] p-5 shadow-xs" id="presets-box">
            <div className="flex items-center gap-2 mb-3.5">
              <BookOpen className="w-4.5 h-4.5 text-[#1E40AF]" />
              <h4 className="text-sm font-semibold text-gray-900">中文高频异构适配模组</h4>
            </div>
            <p className="text-xs text-[#6B7280] mb-4">
              点击以下经典异构场景，系统将自动注入特异的 SQL 样板以进行方言重构比对：
            </p>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {SQL_EXAMPLES.map((item) => (
                <button
                  key={item.id}
                  onClick={() => loadPreset(item)}
                  className="text-left text-xs p-3.5 border border-gray-100 hover:border-[#3B82F6]/40 bg-[#F8FAFC] hover:bg-blue-50/40 rounded-xl transition duration-250 flex items-start gap-3 group"
                >
                  <div className="p-1.5 bg-white border border-gray-100 rounded-lg group-hover:bg-blue-50 text-sky-600 transition">
                    <Database className="w-4 h-4" />
                  </div>
                  <div className="flex-1">
                    <span className="font-semibold text-gray-800 flex items-center gap-1 group-hover:text-[#3B82F6] transition">
                      {item.name}
                      <ChevronRight className="w-3 h-3 opacity-0 group-hover:opacity-100 transform group-hover:translate-x-0.5 transition" />
                    </span>
                    <p className="text-[11px] text-[#6B7280] mt-0.5 line-clamp-1">{item.description}</p>
                  </div>
                </button>
              ))}
            </div>
          </div>

          {/* ACTIVE SOURCE HIGHLIGHT FEATURES */}
          <div className="bg-[#F8FAFC] rounded-2xl border border-[#E5E7EB] p-5">
            <div className="flex items-center justify-between gap-2 mb-3">
              <span className="text-xs font-semibold text-gray-500 uppercase tracking-widest">
                源方言方差参考手册 (Source DB Details)
              </span>
              <span className="text-[10px] bg-sky-100 text-[#1E40AF] font-bold px-2 py-0.5 rounded-full">
                {activeSourceInfo.badge}
              </span>
            </div>
            <h5 className="font-bold text-gray-800 text-sm mb-2 flex items-center gap-1">
              <Database className="w-4.5 h-4.5 text-blue-500" />
              {activeSourceInfo.title}
            </h5>
            <ul className="text-xs text-gray-600 space-y-1.5 ml-1">
              {activeSourceInfo.features.map((feat, i) => (
                <li key={i} className="flex items-start gap-1.5">
                  <span className="text-[#3B82F6] font-bold mt-0.5">•</span>
                  <span>{feat}</span>
                </li>
              ))}
            </ul>
          </div>

        </section>

        {/* INTERMEDIATE CONVERSION CONTROLLER (1 col on large screen, OR integrated on mobile) */}
        <section className="lg:col-span-6 flex flex-col gap-6" id="sql-output-section">
          
          <div className="bg-white rounded-2xl border border-[#E5E7EB] shadow-xs flex flex-col overflow-hidden">
            {/* OUTPUT HEADER */}
            <div className="bg-slate-50 border-b border-[#E5E7EB] px-5 py-3.5 flex items-center justify-between flex-wrap gap-4">
              <div className="flex items-center gap-2">
                <span className="w-3 h-3 rounded-full bg-emerald-500 animate-pulse" />
                <h3 className="text-sm font-semibold text-gray-900">重构结果 SQL 输出区 (Target)</h3>
              </div>

              {/* TARGET THEME SELECTOR */}
              <div className="flex items-center gap-1.5" id="target-dialect-selector">
                <span className="text-xs font-semibold text-[#6B7280]">目标类型:</span>
                <select
                  value={targetDialect}
                  onChange={(e) => setTargetDialect(e.target.value as Dialect)}
                  className="text-xs font-bold text-white bg-[#3B82F6] hover:bg-[#1E40AF] px-3 py-1.5 rounded-lg border-0 focus:ring-2 focus:ring-blue-300 transition shadow-xs cursor-pointer"
                >
                  <option value="mysql">MySQL 8.0+</option>
                  <option value="mysql57">MySQL 8.0以下 (5.7及以下)</option>
                  <option value="oracle">Oracle DDL/DML</option>
                  <option value="sqlserver">SQL Server 2016+</option>
                  <option value="sqlserver2008">SQL Server 2008-2014</option>
                  <option value="dm">达梦 (DM 8)</option>
                </select>
              </div>
            </div>

            {/* ACTION TRIGGERS OVERLAY */}
            <div className="bg-white px-5 py-3 border-b border-[#E5E7EB] flex items-center justify-between flex-wrap gap-3">
              <div className="flex items-center gap-2">
                {convertedSql ? (
                  <div className="flex items-center gap-1 text-xs">
                    {syntaxCheckPassed ? (
                      <span className="text-emerald-600 bg-emerald-50 px-2 py-0.5 rounded font-medium flex items-center gap-1">
                        <CheckCircle className="w-3.5 h-3.5" />
                        AST结构转换成功
                      </span>
                    ) : (
                      <span className="text-amber-600 bg-amber-50 px-2 py-0.5 rounded font-medium flex items-center gap-1">
                        <AlertTriangle className="w-3.5 h-3.5" />
                        AI提示需要确认
                      </span>
                    )}

                    {containsWarnings && (
                      <span className="text-rose-600 bg-rose-50 px-2 py-0.5 rounded font-medium flex items-center gap-1 animate-pulse">
                        <AlertTriangle className="w-3.5 h-3.5" />
                        高危方言差异预警
                      </span>
                    )}
                  </div>
                ) : (
                  <span className="text-xs text-[#6B7280]">
                    准备就绪。设定右侧目标，点击下方重构，立刻得到专家级精准重构。
                  </span>
                )}
              </div>

              {/* ACTION BUTTONS */}
              <div className="flex items-center gap-2">
                {convertedSql && (
                  <>
                    <button
                      onClick={handleCopy}
                      className="flex items-center gap-1 text-xs text-gray-600 hover:text-gray-900 bg-gray-50 hover:bg-gray-100 border border-gray-200 px-3 py-1.5 rounded-lg transition"
                      title="复制到剪贴板"
                    >
                      {copySuccess ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-emerald-600" />
                          <span className="text-emerald-600 font-semibold">已复制</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" />
                          <span>复制 SQL</span>
                        </>
                      )}
                    </button>

                    <button
                      onClick={handleDownload}
                      className="flex items-center gap-1 text-xs text-gray-600 hover:text-gray-900 bg-gray-50 hover:bg-gray-100 border border-gray-200 px-3 py-1.5 rounded-lg transition"
                      title="下载转换后SQL文件"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>下载 SQL</span>
                    </button>
                  </>
                )}
              </div>
            </div>

            {/* ERROR DISPLAY */}
            {errorMsg && (
              <div className="bg-rose-50 border-b border-rose-100 px-5 py-3 text-xs text-rose-600 flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 flex-shrink-0" />
                <span>{errorMsg}</span>
              </div>
            )}

            {/* CONVERT TRIGGER ROW (DOCK) */}
            <div className="bg-slate-100 p-4 border-b border-[#E5E7EB] flex items-center justify-between gap-4">
              <span className="text-xs text-[#6B7280] hidden sm:inline">
                将
                <strong className="text-gray-800 mx-1">
                  {sourceDialect === 'auto' ? `Auto (${detectedDialect})` : sourceDialect}
                </strong>
                等价重组为
                <strong className="text-gray-800 mx-1">{targetDialect}</strong>
              </span>

              <button
                id="convert-button"
                onClick={handleConvert}
                disabled={converting}
                className={`w-full sm:w-auto flex items-center justify-center gap-2 bg-gradient-to-r from-[#3B82F6] to-[#1E40AF] text-white hover:opacity-95 font-bold px-6 py-2.5 rounded-xl transition shadow-md active:scale-98 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed`}
              >
                {converting ? (
                  <>
                    <RefreshCw className="w-4.5 h-4.5 animate-spin" />
                    <span>AST 云端精准映射中...</span>
                  </>
                ) : (
                  <>
                    <ArrowRightLeft className="w-4.5 h-4.5 text-blue-200" />
                    <span>一键重组目标 SQL</span>
                  </>
                )}
              </button>
            </div>

            {/* MONACO EDITOR OUTLET */}
            <div className="relative flex-1" id="converted-output-container" style={{ minHeight: "313px" }}>
              {convertedSql ? (
                <Editor
                  height="313px"
                  language="sql"
                  value={convertedSql}
                  theme="vs-light"
                  options={{
                    readOnly: true,
                    minimap: { enabled: false },
                    fontSize: 13,
                    fontFamily: 'var(--font-mono)',
                    automaticLayout: true,
                    lineNumbers: 'on',
                    wordWrap: 'on',
                    scrollBeyondLastLine: false,
                    padding: { top: 12, bottom: 12 }
                  }}
                />
              ) : (
                <div className="absolute inset-0 bg-[#F8FAFC]/50 flex flex-col items-center justify-center text-center p-6" style={{ minHeight: "313px" }}>
                  <div className="p-4 bg-white border border-[#E5E7EB] rounded-2xl text-gray-300 shadow-xs mb-3">
                    <Database className="w-10 h-10 animate-bounce text-[#3B82F6]/60" />
                  </div>
                  <h5 className="text-sm font-bold text-gray-700">等待触发方言转换</h5>
                  <p className="text-xs text-[#6B7280] max-w-sm mt-1">
                    点击上方的“一键重组目标 SQL”按钮，系统将根据选中的源和目标类型转换完备结构，并在本侧实时生成对应高亮代码。
                  </p>
                </div>
              )}
            </div>

            {/* WARNING BAR IN CASE STATEMENT CANNOT SCALE */}
            {containsWarnings && (
              <div className="bg-rose-50 border-t border-rose-200 px-5 py-3 text-xs text-rose-700">
                <div className="flex items-start gap-2">
                  <AlertTriangle className="w-4.5 h-4.5 text-rose-500 mt-0.5 flex-shrink-0" />
                  <div>
                    <span className="font-bold">高危兼容性人工确认警告：</span>
                    <p className="text-rose-600 font-mono mt-1">
                      转换引擎已自动标记「/* 警告：此处无法完美转换，请人工复核 */」注释。通常是由于原方言在分页偏移、层级连接、特定系统元表视图访问等高差异特性上无法 100% 免密转换。多见于 MySQL GROUP_CONCAT 与 Oracle LISTAGG 的复杂聚合，或 Sequence 触发器绑定等。请对照注释进行复核。
                    </p>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* ACTIVE TARGET SPECIFIC INFOS */}
          <div className="bg-[#F8FAFC] rounded-2xl border border-[#E5E7EB] p-5">
            <div className="flex items-center justify-between gap-2 mb-3">
              <span className="text-xs font-semibold text-gray-500 uppercase tracking-widest">
                目标方言适配规范一览 (Target DB Specifications)
              </span>
              <span className="text-[10px] bg-emerald-100 text-emerald-800 font-bold px-2 py-0.5 rounded-full">
                {activeTargetInfo.badge}
              </span>
            </div>
            <h5 className="font-bold text-gray-800 text-sm mb-2 flex items-center gap-1">
              <Database className="w-4.5 h-4.5 text-emerald-600" />
              {activeTargetInfo.title}
            </h5>
            <ul className="text-xs text-gray-600 space-y-1.5 ml-1">
              {activeTargetInfo.features.map((feat, i) => (
                <li key={i} className="flex items-start gap-1.5">
                  <span className="text-emerald-500 font-bold mt-0.5">•</span>
                  <span>{feat}</span>
                </li>
              ))}
            </ul>
          </div>

          {/* CONVERSION REPORT & REMARKS LOG (BENTO BOX GRID ACCENT) */}
          <AnimatePresence>
            {convertedSql && remarks.length > 0 && (
              <motion.div
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 12 }}
                className="bg-white rounded-2xl border border-[#E5E7EB] p-5"
              >
                <div className="flex items-center gap-2 mb-3.5 border-b border-gray-100 pb-2.5">
                  <Sparkles className="w-4.5 h-4.5 text-blue-500" />
                  <h4 className="text-sm font-semibold text-gray-900">语法树映射分析日志 (Conversion Trace List)</h4>
                </div>

                <div className="space-y-2.5">
                  {remarks.map((remark, idx) => (
                    <div key={idx} className="flex items-start gap-2.5 text-xs">
                      <div className="w-5 h-5 rounded-full bg-blue-50 flex items-center justify-center text-blue-600 border border-blue-100 font-mono text-[10px] flex-shrink-0 mt-0.5">
                        {idx + 1}
                      </div>
                      <span className="text-gray-700 leading-relaxed font-mono">{remark}</span>
                    </div>
                  ))}
                </div>

                <div className="mt-4 p-3 bg-slate-50 border border-gray-100 rounded-xl text-[11px] text-[#6B7280] leading-relaxed">
                  <strong>专家建议：</strong> 本日志通过后台正则及 AST 双内核提取差异点。已自动适配系统关键字。由于各种方言对底层事务隔离级别、全局索引存储分配各异，完成 DDL 迁移后请执行基础压力测试。
                </div>
              </motion.div>
            )}
          </AnimatePresence>

        </section>
      </main>

      {/* FOOTER */}
      <footer className="bg-white border-t border-gray-200 py-6 mt-12 px-6">
        <div className="max-w-7xl mx-auto flex flex-col md:flex-row items-center justify-between gap-4 text-xs text-[#6B7280]">
          <div className="flex items-center gap-2.5">
            <span className="p-1 px-1.5 bg-[#3B82F6]/10 text-[#3B82F6] font-bold rounded">DM-Adapters</span>
            <p>10年数据架构精加工，匠心打造异构数据库一击转换神器</p>
          </div>
          <div className="flex items-center gap-4">
            <span>标准方言版本：MySQL 8.0, Oracle 12c-19c, SQL Server 2016-2022, 达梦8.0 (DM8)</span>
          </div>
        </div>
      </footer>

      {/* SUCCESS TOAST OVERLAY */}
      <AnimatePresence>
        {successToast && (
          <motion.div
            initial={{ opacity: 0, y: -24, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -24, scale: 0.95 }}
            className="fixed top-6 left-1/2 -translate-x-1/2 z-50 bg-slate-900/95 text-white shadow-2xl rounded-xl px-5 py-3 border border-slate-800/80 flex items-center gap-2.5 text-xs font-medium backdrop-blur-md"
          >
            <CheckCircle2 className="w-4 h-4 text-emerald-400 flex-shrink-0" />
            <span>{successToast}</span>
          </motion.div>
        )}
      </AnimatePresence>

      {/* VERSION HISTORY SIDEBAR DRAWER */}
      <AnimatePresence>
        {showHistory && (
          <>
            {/* Backdrop overlay */}
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setShowHistory(false)}
              className="fixed inset-0 bg-slate-950/40 backdrop-blur-xs z-50 cursor-pointer"
            />

            {/* Sliding panel */}
            <motion.div
              initial={{ x: "100%" }}
              animate={{ x: 0 }}
              exit={{ x: "100%" }}
              transition={{ type: "spring", damping: 25, stiffness: 220 }}
              className="fixed right-0 top-0 bottom-0 w-full sm:w-[460px] bg-white shadow-2xl border-l border-slate-200 z-50 flex flex-col overflow-hidden"
            >
              {/* Header */}
              <div className="p-5 border-b border-slate-150 bg-slate-50 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <History className="w-5 h-5 text-emerald-600" />
                  <div>
                    <h3 className="font-bold text-slate-900 text-sm">本地历史版本库</h3>
                    <p className="text-[10px] text-slate-500">最近30次自动/手动代码快照备份</p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  {history.length > 0 && (
                    <button
                      onClick={clearAllHistory}
                      className="text-[11px] text-rose-600 hover:text-rose-700 hover:bg-rose-50 px-2.5 py-1 rounded-lg font-semibold transition cursor-pointer flex items-center gap-1"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      清空历史
                    </button>
                  )}
                  <button
                    onClick={() => setShowHistory(false)}
                    className="p-1.5 text-slate-400 hover:text-slate-600 hover:bg-slate-100 rounded-lg transition cursor-pointer"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>
              </div>

              {/* List or Empty State */}
              <div className="flex-1 overflow-y-auto p-4 space-y-3.5 bg-slate-50/50">
                {history.length === 0 ? (
                  <div className="h-full flex flex-col items-center justify-center text-center p-8">
                    <div className="p-4 bg-slate-100 rounded-full text-slate-400 mb-3">
                      <Layers className="w-8 h-8" />
                    </div>
                    <h4 className="text-sm font-bold text-slate-700">暂无版本记录</h4>
                    <p className="text-xs text-slate-500 mt-1 max-w-xs leading-relaxed">
                      当您导入SQL脚本、追加文件、或成功一键翻译对方言之后，系统会自动在此将差异状态完整存档，方便随时一键时光回溯！
                    </p>
                    <button
                      onClick={() => {
                        addHistoryItem('manual', '初始快照');
                        showToastMsg("已创建当前编辑器初始快照！");
                      }}
                      className="mt-5 px-4 py-2 bg-[#3B82F6] hover:bg-[#2563EB] text-white font-bold text-xs rounded-xl shadow-sm transition active:scale-95 cursor-pointer"
                    >
                      备份当前状态快照
                    </button>
                  </div>
                ) : (
                  history.map((item) => {
                    const isExpanded = expandedHistoryId === item.id;
                    
                    // Get badge style based on type
                    let typeBadge = "bg-indigo-50 text-indigo-700 border-indigo-100";
                    let typeName = "手动快照";
                    if (item.type === 'import') {
                      typeBadge = "bg-blue-50 text-blue-700 border-blue-100";
                      typeName = item.fileName ? `导入: ${item.fileName}` : "文件导入";
                    } else if (item.type === 'convert') {
                      typeBadge = "bg-emerald-50 text-emerald-700 border-emerald-100";
                      typeName = "方言重建";
                    }

                    return (
                      <div
                        key={item.id}
                        className={`bg-white border rounded-xl shadow-2xs overflow-hidden transition-all duration-200 ${
                          isExpanded ? "ring-2 ring-emerald-500/35 border-emerald-400" : "border-slate-200/90 hover:border-slate-300"
                        }`}
                      >
                        {/* Header summary section */}
                        <div
                          onClick={() => setExpandedHistoryId(isExpanded ? null : item.id)}
                          className="p-4 cursor-pointer select-none flex items-start justify-between gap-3"
                        >
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2 flex-wrap mb-1.5">
                              <span className={`text-[10px] uppercase font-bold px-2 py-0.5 rounded border ${typeBadge}`}>
                                {typeName}
                              </span>
                              <span className="text-[10px] text-slate-400 font-mono tracking-tight font-medium">
                                {item.timestamp}
                              </span>
                            </div>
                            
                            <div className="flex items-center gap-1.5 text-xs text-slate-600 font-medium">
                              <span className="font-bold text-slate-800 uppercase text-[11px]">
                                {item.sourceDialect === 'auto' ? '自动' : item.sourceDialect}
                              </span>
                              <ArrowRightLeft className="w-3 h-3 text-slate-400" />
                              <span className="font-bold text-slate-800 uppercase text-[11px]">
                                {item.targetDialect}
                              </span>
                              <span className="text-[10px] text-slate-400 font-normal">
                                ({item.sourceSql.length} 字符)
                              </span>
                            </div>
                          </div>

                          <div className="flex items-center gap-1 flex-shrink-0">
                            <button
                              onClick={(e) => deleteHistoryItem(item.id, e)}
                              className="p-1 text-slate-300 hover:text-rose-600 hover:bg-rose-50 rounded-md transition duration-150 cursor-pointer"
                              title="删除此条记录"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                            <ChevronDown className={`w-4 h-4 text-slate-400 transition-transform duration-250 ${isExpanded ? "transform rotate-180" : ""}`} />
                          </div>
                        </div>

                        {/* Expandable detailed preview section */}
                        <AnimatePresence>
                          {isExpanded && (
                            <motion.div
                              initial={{ height: 0, opacity: 0 }}
                              animate={{ height: "auto", opacity: 1 }}
                              exit={{ height: 0, opacity: 0 }}
                              transition={{ duration: 0.2 }}
                              className="border-t border-slate-100 bg-slate-50/50"
                            >
                              <div className="p-4 space-y-3">
                                <div className="grid grid-cols-2 gap-3.5">
                                  {/* Source Code preview box */}
                                  <div>
                                    <div className="text-[10px] text-slate-500 font-semibold mb-1 uppercase tracking-wider">源段 SQL 代码：</div>
                                    <div className="p-2 bg-slate-900 text-slate-100 rounded-lg max-h-32 overflow-y-auto text-[10px] font-mono whitespace-pre-wrap break-all border border-slate-800 leading-normal select-text">
                                      {item.sourceSql || "(空白代码块)"}
                                    </div>
                                  </div>

                                  {/* Target Code preview box */}
                                  <div>
                                    <div className="text-[10px] text-slate-500 font-semibold mb-1 uppercase tracking-wider">重构等同代码：</div>
                                    <div className="p-2 bg-emerald-950 text-emerald-100 rounded-lg max-h-32 overflow-y-auto text-[10px] font-mono whitespace-pre-wrap break-all border border-emerald-900 leading-normal select-text">
                                      {item.convertedSql || "/* (未执行过一键翻译重组) */"}
                                    </div>
                                  </div>
                                </div>

                                {/* Info checklist if remarks exist */}
                                {item.remarks && item.remarks.length > 0 && (
                                  <div className="p-2.5 bg-sky-50 rounded-lg border border-sky-100 text-[10px] text-sky-900">
                                    <span className="font-bold">当时转换特征志：</span>
                                    <ul className="list-disc list-inside mt-1 space-y-0.5 text-sky-850">
                                      {item.remarks.slice(0, 3).map((rem, idx) => (
                                        <li key={idx} className="truncate">{rem}</li>
                                      ))}
                                      {item.remarks.length > 3 && <li>...等更多特性</li>}
                                    </ul>
                                  </div>
                                )}

                                {/* Trigger rollback bar button */}
                                <div className="flex gap-2">
                                  <button
                                    onClick={() => rollbackToHistoryItem(item)}
                                    className="flex-1 flex items-center justify-center gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs py-2 px-3 rounded-lg transition shadow-sm active:scale-98 cursor-pointer"
                                  >
                                    <RotateCcw className="w-3.5 h-3.5" />
                                    立即回滚应用此版本
                                  </button>
                                  <button
                                    onClick={() => {
                                      // Quick preview code to original clipboard or modal
                                      navigator.clipboard.writeText(item.sourceSql);
                                      showToastMsg("原始SQL已被拷贝到剪切板");
                                    }}
                                    className="flex items-center justify-center gap-1 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold text-xs px-2.5 py-2 rounded-lg transition cursor-pointer"
                                    title="拷贝本版本的原始SQL"
                                  >
                                    拷贝原始
                              </button>
                                </div>
                              </div>
                            </motion.div>
                          )}
                        </AnimatePresence>
                      </div>
                    );
                  })
                )}
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>
    </div>
  );
}
