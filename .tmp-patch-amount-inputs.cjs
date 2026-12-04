const fs = require('fs');
const replaceOnce = (source, before, after, description) => {
    const index = source.indexOf(before);
    if (index < 0) throw new Error(`Missing ${description}`);
    if (source.indexOf(before, index + before.length) >= 0) throw new Error(`Ambiguous ${description}`);
    return source.slice(0, index) + after + source.slice(index + before.length);
};
const appPath = 'src/App.tsx';
let app = fs.readFileSync(appPath, 'utf8');
app = replaceOnce(app, '<div className="budget-input-wrap"><input id="monthly-budget-input" type="number" min="0" step="1" inputMode="numeric" value={budgetInput} onChange={(event) => setBudgetInput(event.target.value)} placeholder="예: 500000" aria-label={`${monthLabel(visibleMonth)} 예산 입력`} /><span>원</span></div>', '<div className="budget-input-wrap"><AmountInput id="monthly-budget-input" value={budgetInput} onValueChange={setBudgetInput} placeholder="예: 500000" aria-label={`${monthLabel(visibleMonth)} 예산 입력`} /><span className="amount-currency">원</span></div>', 'monthly budget input');
app = replaceOnce(app, '<label>예산 금액<input ref={categoryBudgetInputRef} id="category-budget-input" type="number" min="0" step="1" inputMode="numeric" value={categoryBudgetInput} onChange={(event) => setCategoryBudgetInput(event.target.value)} placeholder="원 단위 금액" /></label>', '<label>예산 금액<AmountInput inputRef={categoryBudgetInputRef} id="category-budget-input" value={categoryBudgetInput} onValueChange={setCategoryBudgetInput} placeholder="원 단위 금액" /></label>', 'category budget input');
app = replaceOnce(app, '<span>원</span></div><small>0보다 큰 원 단위 금액을 입력해 주세요.</small>', '<span className="amount-currency">원</span></div><small>0보다 큰 원 단위 금액을 입력해 주세요.</small>', 'transaction currency');
app = replaceOnce(app, 'const amountText = categoryBudgetInput.trim();', 'const amountText = stripAmountFormatting(categoryBudgetInput).trim();', 'category budget parsing');
fs.writeFileSync(appPath, app);
const recurringPath = 'src/FixedExpenseManager.tsx';
let recurring = fs.readFileSync(recurringPath, 'utf8');
recurring = replaceOnce(recurring, '<span>원</span></div></label>', '<span className="amount-currency">원</span></div></label>', 'recurring currency');
fs.writeFileSync(recurringPath, recurring);
console.log('Updated all app amount inputs and currency hooks.');
