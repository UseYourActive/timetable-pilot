## The whole picture
The application is half of the master's degree; the other half is the thesis that explains it and the defence. The thesis is written in Bulgarian, in the official template, and describes the problem, the design, the implementation and the results. It grows together with the code: a section is written when the thing it describes exists. An examiner agent checks every statement against the code, the measurements and the sources, and the author reads, corrects and owns every chapter.

## Goal
A complete thesis of at least 120 pages without appendices (planned: 140) in Bulgarian, in the official template, in which every statement is proven, and a prepared defence.

## Who benefits
- **The author**, who gets drafts to correct instead of empty pages.
- **The supervisor and examiners**, who can follow every statement to its proof.

## What it contains
1. **Basis:** the Word file built from the text (#106), and the details only the author knows (#105).
2. **Problem and requirements:** existing solutions and technologies (#108), requirements (#107).
3. **Design:** the drawing tool (#109), then the UML diagrams (#110, #111), data model and mockups (#112), architecture and decisions (#113).
4. **Implementation:** data, modules and algorithms (#114), user interface (#115).
5. **Results:** tests and measurements (#116).
6. **The frame:** introduction and conclusion (#117), appendices (#118). They come late, because they sum up the rest.
7. **The end:** a complete check (#119) and the presentation (#120).

## Already there
The template, the writing rules, the outline, the script that builds the Word file, the requirements, and the chapter about the problem and existing solutions.

## Not part of it
- The personal parts, marked `[АВТОР: …]`. Only the author writes them.
- Handing in and defending the thesis.
- Changing the title or the annotation.

## Done when
- The Word file is built without errors from the text and follows the official template.
- Every chapter of the outline is written, and every number and statement has a source that was checked.
- All required UML diagrams are included, in one style.
- The author has read every chapter, and no open mark is left.
- Slides, likely questions and a plan for the demonstration exist.

## Depends on and affects
Follows the other epics: design needs the arc42 chapters (#22), results need the measurements (#89, #52), and pictures of the client need finished pages. A feature that changes later means its section has to be read again.

## Risks and open questions
- T1-T5 need the supervisor: how help from tools is declared, the exact chapter titles, the appendices, the plagiarism check and the style of the sources. T1 and T2 should be answered early.
- Text written before a feature is finished becomes wrong without anyone noticing. The complete check looks for this.

## Where to read more
- [Rules and way of working]({main}/thesis/README.md)
- [Outline]({main}/thesis/outline.md)
- [Annotation]({main}/docs/annotation.md)
- [Open questions T1-T5]({main}/docs/open-questions.md)
