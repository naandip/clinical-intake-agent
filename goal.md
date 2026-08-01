The goal is to build a web app with two views. A patient view
and a doctor's view. The patient's view contains an intake form,
but everything thing is done through voice. The patient doesnt have to type
anything. It contains a button that says start intake and when pressed
it boots up a form with basic details, and history blurbs.
The center point of this project is the voice agent based intake,
where the person can dictate all of the details, and the two way voice
agent speaks to the user to prompt them into answering the question, takes
a detailed history by interactively prodding them for more information
andn in the end, can summarize the inforomation given to the doctor
by relevance, presenting the summary alongside an option to view the
full history, and recommending a specialist.

The voice agent uses an api to stream spoken words into text, which are then
streamed to an llm. THe llm has the choice to interject, as the tokens come in
at any point, to 1) Fill out the form live in front of them as details are provided
2) Prod the user for clarification and more detail. The llm if it needs to speak to the
user, does so through voice, through another api, and the llm is aware of the entire
conversatioan.
