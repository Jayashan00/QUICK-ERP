package com.quickerp.ai;

import java.util.Locale;
import static com.quickerp.ai.AiModels.Intent;

/** Deterministic routing keeps the model away from SQL, permissions and tool selection. */
public final class AiIntentResolver {
    public boolean isSimplePosSalesQuestion(String message) {
        String text = message == null ? "" : message.toLowerCase(Locale.ROOT).trim()
                .replaceAll("[?.!]+$", "").trim().replaceAll("\\s+", " ");
        return text.matches("^(?:pos|point of sale) sales (?:kiyada|kiyd|kiyak|total|amount)$")
                || text.matches("^(?:total|amount of|how much(?: are| were| is)?|what (?:is|are)) (?:the )?(?:pos|point of sale) sales$");
    }

    /** A plain count can use the authorized aggregate tool without model tool-selection rounds. */
    public String simpleCountResource(String message) {
        String text = message == null ? "" : message.toLowerCase(Locale.ROOT).trim()
                .replaceAll("[?.!]+$", "").trim().replaceAll("\\s+", " ");
        if (text.matches("^(?:how many|count(?: of)?|total(?: number of)?) (?:support|supports|help desk) tickets?(?: (?:do we have|are there|in (?:my|our|the) (?:company|branch)))?$")
                || text.matches("^(?:support|supports) tickets? (?:count|total)$")) return "support_tickets";
        String entity = "(employees?|staff|suppliers?|customers?|products?)";
        java.util.regex.Matcher match = java.util.regex.Pattern.compile(
                "^(?:how many|count(?: of)?|total(?: number of)?) " + entity + "(?: (?:do we have|are there|in (?:my|our|the) (?:company|branch)))?$")
                .matcher(text);
        if (!match.matches()) match = java.util.regex.Pattern.compile(
                "^" + entity + "(?:la)? (?:kiyak|kiyk) (?:innawada|innawa|innwd|innwada)$")
                .matcher(text);
        if (!match.matches()) match = java.util.regex.Pattern.compile(
                "^" + entity + " (?:count|total)$").matcher(text);
        if (!match.matches()) return null;
        String noun = match.group(1);
        if (noun.startsWith("employee") || noun.equals("staff")) return "employees";
        if (noun.startsWith("supplier")) return "suppliers";
        if (noun.startsWith("customer")) return "customers";
        return "products";
    }

    public boolean isUnfilteredProfitQuestion(String message) {
        String text = message == null ? "" : message.toLowerCase(Locale.ROOT).trim();
        boolean metric = text.matches(".*\\b(profit|profits|profit and loss|profit & loss|p&l|net income|net earnings)\\b.*");
        boolean period = text.matches(".*\\b(today|yesterday|week|month|quarter|year|since|before|after|between|from|last|this|202[0-9]|margin|forecast|projected)\\b.*");
        return metric && !period;
    }
    public boolean isCurrentRoleQuestion(String message) {
        String text = message == null ? "" : message.toLowerCase(Locale.ROOT).trim();
        return text.matches(".*\\b(my|mine|current|assigned|mage|ape|oyage)\\s+role\\b.*")
                || text.matches(".*\\brole\\s+(?:eka|ek)\\s+(?:mokakda|mokkda|mokkd).*")
                || text.matches(".*\\bwhat role (?:do i have|am i assigned).*");
    }
    public boolean isCurrentCompanyNameQuestion(String message) {
        String text = message == null ? "" : message.toLowerCase(Locale.ROOT).trim();
        return text.matches(".*\\b(my|our|current|ape|mage|oyage)\\s+(company|business|tenant)\\s+(name|nama).*")
                || text.matches(".*\\b(ape|mage|oyage)\\s+company\\s+(eka|ek|mokakda|mokkda|mokkd).*")
                || text.matches("^(what is|what's|tell me|show me)\\s+(the\\s+)?company name\\b.*")
                || text.matches("^company name\\s+(eka|ek|mokakda|mokkda|mokkd).*");
    }

    public String currentCompanyProfileField(String message) {
        String text = message == null ? "" : message.toLowerCase(Locale.ROOT).trim();
        boolean companyContext = text.matches(".*\\b(company|headquarters|head office|registered office)\\b.*")
                || text.matches(".*\\b(my|our|ape|mage|oyage)\\s+(address|addrees|adress|email|phone|website)\\b.*");
        if (!companyContext) return null;
        if (text.matches(".*\\b(address|addrees|adress|lipinaya|lippinaya)\\b.*")) return "address";
        if (text.matches(".*\\b(postal|zip)\\b.*")) return "postalCode";
        if (text.matches(".*\\b(city|nagaraya)\\b.*")) return "city";
        if (text.matches(".*\\b(country|rata)\\b.*")) return "country";
        if (text.matches(".*\\b(email|e-mail)\\b.*")) return "email";
        if (text.matches(".*\\b(phone|telephone|contact number)\\b.*")) return "phone";
        if (text.matches(".*\\b(website|web site)\\b.*")) return "website";
        if (text.matches(".*\\b(registration number|registration no)\\b.*")) return "registrationNumber";
        if (text.matches(".*\\b(tax number|tax no)\\b.*")) return "taxNumber";
        if (text.matches(".*\\b(legal name)\\b.*")) return "legalName";
        if (text.matches(".*\\b(currency)\\b.*")) return "currency";
        return null;
    }

    public Intent resolve(String message) {
        String text = message == null ? "" : message.toLowerCase(Locale.ROOT).trim();
        if (text.matches("^(hi|hello|hey|greetings|good morning|good afternoon|good evening)(\\s+(there|vyro|assistant))?[!.?\\s]*$")) return Intent.GREETING;
        if (has(text, "what can you do", "how can you help", "what can i ask", "help me",
                "oyata puluwan monawada", "oyt puluwm monw", "puluwm monw krnnd", "monawada karanna puluwan")) return Intent.HELP;
        if (text.matches(".*\\b(create|add|edit|update|delete|remove|approve|post|pay|change|adjust|transfer|cancel)\\b.*")) return Intent.WRITE_ACTION;
        if (has(text, "low stock", "low stocks", "low in stock", "reorder level", "running out")) return Intent.LOW_STOCK;
        if (has(text, "stock level", "stock of", "available stock", "on hand")) return Intent.STOCK_LEVEL;
        if (has(text, "overdue invoice", "past due")) return Intent.OVERDUE_INVOICES;
        if (has(text, "unpaid invoice", "customer balance", "outstanding receivable", "customers owe")) return Intent.CUSTOMER_BALANCES;
        if (has(text, "customer detail", "customers detail", "customer information", "customers information",
                "customer names", "list customers", "show customers", "give customers", "all customers", "customer list")) return Intent.CUSTOMER_DETAILS;
        if (has(text, "supplier detail", "suppliers detail", "supplier information", "suppliers information",
                "list suppliers", "show suppliers", "give suppliers", "all suppliers", "supplier list",
                "suplier detail", "supliers detail", "supplier details denn", "supliers details denn")) return Intent.SUPPLIER_DETAILS;
        if (has(text, "supplier count", "total supplier", "how many supplier", "suppliersla kiyak innawada",
                "suppliersla kiyk innwd", "supplierla kiyak", "supplierla kiyk")) return Intent.SUPPLIERS;
        if (has(text, "purchase order", "latest po", "recent po")) return Intent.PURCHASE_ORDERS;
        if (has(text, "attendance", "absent", "late employee")) return Intent.ATTENDANCE;
        if (has(text, "employee detail", "employee information", "employee names", "list employees", "show employees", "who works", "staff details", "staff list")) return Intent.EMPLOYEE_DETAILS;
        if (has(text, "how many employee", "employee count", "total employee", "employees work", "employees have my company", "workforce size", "staff count")) return Intent.EMPLOYEES;
        if (has(text, "leave balance", "leave summary", "leave request")) return Intent.LEAVE;
        if (has(text, "payroll", "payslip", "salary summary")) return Intent.PAYROLL;
        if (has(text, "expense", "spending", "cost this month")) return Intent.EXPENSES;
        if (has(text, "project", "milestone", "project status")) return Intent.PROJECTS;
        if (has(text, "list companies", "show companies", "all companies", "all company names", "platform companies",
                "tenant details", "list tenants", "all tenant")) return Intent.COMPANY_DETAILS;
        if (has(text, "sale", "revenue", "sales total", "sold today")) return Intent.TODAY_SALES;
        return Intent.UNSUPPORTED;
    }

    private static boolean has(String text, String... phrases) {
        for (String phrase : phrases) if (text.contains(phrase)) return true;
        return false;
    }
}
