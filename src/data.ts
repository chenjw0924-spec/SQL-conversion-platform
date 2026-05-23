import { SqlExample } from "./types";

export const SQL_EXAMPLES: SqlExample[] = [
  {
    id: "page_query",
    name: "分页查询差异 (Pagination)",
    description: "MySQL的LIMIT分页转为Oracle、SQL Server和达梦对应的多行提取机制",
    source: "mysql",
    sql: `/* MySQL 典型分页查询 */
SELECT id, username, email, login_ip, create_time 
FROM sys_user 
WHERE status = 1 
ORDER BY create_time DESC 
LIMIT 20, 10;`
  },
  {
    id: "date_calc",
    name: "时间日期计算 (Date Math)",
    description: "MySQL/SQL Server/Oracle/达梦在当前时间、日期转化格式上的固有差异",
    source: "mysql",
    sql: `/* 带有时间格式化与日期过滤的复杂查询 */
SELECT 
  order_id,
  user_id,
  DATE_FORMAT(pay_time, '%Y-%m-%d %H:%i:%s') AS formatted_pay_time,
  IFNULL(shipping_fee, 0.00) AS final_shipping_fee,
  NOW() AS query_execute_time
FROM b_order
WHERE pay_time >= DATE_SUB(CURDATE(), INTERVAL 30 DAY)
  AND status = 'PAID';`
  },
  {
    id: "auto_increment",
    name: "自增主键与DDL差异",
    description: "分析 MySQL AUTO_INCREMENT 怎样完美转换成达梦(IDENTITY)、Oracle(Sequence) 等等",
    source: "mysql",
    sql: `/* 包含自增、字符、时间等多元数据类型的DDL */
CREATE TABLE sys_role (
  role_id INT AUTO_INCREMENT COMMENT '角色唯一ID',
  role_name VARCHAR(128) NOT NULL COMMENT '角色名称',
  role_code VARCHAR(64) UNIQUE COMMENT '识别代码',
  status INT DEFAULT 1 COMMENT '1启用 0禁用',
  remark VARCHAR(512) DEFAULT NULL,
  create_time DATETIME DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (role_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;`
  },
  {
    id: "complex_join",
    name: "复杂关联与特殊机制 (Join/Concat)",
    description: "多表嵌套、字符串合并拼接、Null值替换、高危函数多表提取",
    source: "mysql",
    sql: `/* 带有 CONCAT、IFNULL 以及 GROUP BY 的多表复合统计 */
SELECT 
  d.dept_id,
  d.dept_name,
  GROUP_CONCAT(u.real_name SEPARATOR '; ') AS active_staffs,
  COUNT(u.id) AS staff_count,
  IFNULL(SUM(s.salary_amount), 0.00) AS total_monthly_budget,
  CONCAT('BUDGET-', YEAR(NOW()), '-', d.dept_code) AS budget_serial
FROM sys_department d
LEFT JOIN sys_user u ON d.dept_id = u.dept_id AND u.status = 1
LEFT JOIN hr_salary s ON u.id = s.user_id AND s.is_effective = 1
GROUP BY d.dept_id, d.dept_name, d.dept_code
HAVING staff_count > 0;`
  }
];

export interface InfoCard {
  title: string;
  dialect: string;
  badge: string;
  features: string[];
}

export const DIALECT_INFOS: Record<string, InfoCard> = {
  mysql: {
    title: "MySQL 8.0+ 语法特点",
    dialect: "MySQL 8.0",
    badge: "互联网高吞吐",
    features: [
      "反引号 \` 进行关键字引证与防碰撞",
      "使用 LIMIT offset, count 语法进行行分页控制",
      "IFNULL() 处理空值，CONCAT() 处理字符串拼接",
      "使用 AUTO_INCREMENT 来标志主键或序列递增",
      "原生支持 Window 函数 (ROW_NUMBER() OVER) 与 CTE (WITH)"
    ]
  },
  mysql57: {
    title: "MySQL 8.0以下 (5.7) 语法特点",
    dialect: "MySQL 5.7",
    badge: "经典存量环境",
    features: [
      "【不支持】CTE (WITH AS...) 公用表表达式，需重构为派生子查询",
      "【不支持】Window 窗口分析函数，需利用用户自变量或子查询模拟实现",
      "反引号 \` 关键字引证与 LIMIT 分页",
      "使用 IFNULL 处理空值，不支持 8.0+ 复杂的 JSON 函数"
    ]
  },
  oracle: {
    title: "Oracle 语法特点",
    dialect: "Oracle",
    badge: "金融级高可靠",
    features: [
      "使用双引号 \"COL\" 进行引述，默认高敏对大小写",
      "行分页采用 ROWNUM 条件嵌套或 12c 的 FETCH NEXT",
      "NVL() 处理空值，双管道符 || 用于无缝合并字符串",
      "依托 SEQUENCE 或 12c 专属 IDENTITY 主键自增"
    ]
  },
  sqlserver: {
    title: "SQL Server 2016+ 语法特点",
    dialect: "SQL Server 2016+",
    badge: "企业级强集成",
    features: [
      "使用方括号 [dbo].[table] 进行数据库级别包裹",
      "页数分割采用 SELECT TOP 数量 或 OFFSET FETCH",
      "ISNULL() 处理空值，字符拼接依靠加号 (+)",
      "主键自增采用 IDENTITY(1,1) 特异化声明"
    ]
  },
  sqlserver2008: {
    title: "SQL Server 2008-2014 语法特点",
    dialect: "SQL Server 2008+",
    badge: "企业古典环境",
    features: [
      "【不支持】TRUNCATE TABLE With Partitions 或 STRING_SPLIT() (2016+)",
      "【不支持/低版本不支持】OFFSET FETCH 关键字 (2008版本不支持，需通过 ROW_NUMBER() 实现)",
      "字符拼接仍采用加号 (+)，ISNULL() 处理空值",
      "方括号 [TableName] 段引用与 IDENTITY(1,1) 自增列"
    ]
  },
  dm: {
    title: "达梦 (DM) 语法特点",
    dialect: "DM",
    badge: "国产安全数据库",
    features: [
      "高度兼容 Oracle DDL/DML 与分析函数",
      "同样使用 NVL、TO_DATE、双管道符 (||) 进行转换",
      "【达梦特有】原生支持 IDENTITY(1,1) 主键递增机制",
      "高比例对应 PL/SQL 语法，免除 90% 重构成本"
    ]
  }
};
