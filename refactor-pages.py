from pathlib import Path
import re

path = Path('src/App.tsx')
source = path.read_text(encoding='utf-8')
lines = source.splitlines()

# Remove the decorative welcome panel; the calendar is now the landing content.
lines = [line for line in lines if 'className="welcome-row"' not in line]
# Remove header's global transaction action, keeping page title as an unobtrusive heading.
for index, line in enumerate(lines):
    if '<header className="app-page-header">' in line:
        lines[index] = re.sub(r'<button className="add-button header-add-button".*?</button>', '', line)
        break

# Move the calendar + selected-day panel block out of the former dashboard wrapper.
calendar_index = next(i for i, line in enumerate(lines) if "currentPage === 'calendar' && <div className=\"workspace\"" in line)
calendar_line = lines[calendar_index]
category_start = calendar_line.find('<section className="category-summary">')
if category_start >= 0:
    # The category summary was still adjacent to the calendar; keep it with monthly overview instead.
    category_end = calendar_line.find('</section>}', category_start)
    category = calendar_line[category_start:category_end + len('</section>')] if category_end >= 0 else ''
    calendar_line = calendar_line[:category_start] + calendar_line[category_end + len('</section>'):] if category else calendar_line
else:
    category = ''
lines[calendar_index] = calendar_line

# Localize month navigation controls for the summary page.
for index, line in enumerate(lines):
    if "currentPage === 'monthly-summary'" in line:
        line = line.replace('Previous month', '이전 달').replace('Next month', '다음 달').replace('This month', '이번 달')
        lines[index] = line
        break

# Add the category breakdown under the month summary where it belongs.
if category:
    for index, line in enumerate(lines):
        if "currentPage === 'monthly-summary'" in line:
            line = line.replace('</section></>}', '</section>' + category + '</>}', 1)
            lines[index] = line
            break

path.write_text('\n'.join(lines) + '\n', encoding='utf-8')
