import React from 'react';
import { ChevronRight, ChevronDown } from 'lucide-react';
import { DIFFICULTIES, YEAR_LEVELS, getLevels, getTopics, getSubtopics, isSeniorYear } from './syllabusData';

/**
 * A select that allows the selected value to wrap onto multiple lines.
 * Native <select> clips long text; this overlays the native select invisibly
 * on top of a styled div so the displayed value wraps naturally.
 */
function WrapSelect({ value, onChange, options, className = "" }) {
  return (
    <div className={`relative ${className}`}>
      {/* Visible display — text wraps freely */}
      <div className="w-full min-h-[44px] px-3 py-2.5 pr-8 border border-slate-300 rounded-lg text-base text-gray-900 bg-slate-50 leading-snug pointer-events-none">
        {value}
      </div>
      {/* Chevron */}
      <ChevronDown size={14} className="absolute right-2.5 top-3.5 text-slate-400 pointer-events-none" />
      {/* Invisible native select on top for interaction */}
      <select
        value={value}
        onChange={onChange}
        className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
      >
        {options.map(o => <option key={o} value={o}>{o}</option>)}
      </select>
    </div>
  );
}

export default function SubjectTab({
  year,
  handleYearChange,
  level,
  handleLevelChange,
  topic,
  handleTopicChange,
  subtopic,
  setSubtopic,
  qType,
  setQType,
  difficulty,
  setDifficulty,
  setActiveTab,
}) {
  const isSenior   = isSeniorYear(year);
  const levels     = getLevels(year);
  const topics     = getTopics(year, level);
  const subtopics  = getSubtopics(year, level, topic);

  return (
    <div className="max-w-2xl mx-auto">
      <div className="bg-white border border-slate-200 rounded-xl p-8 mb-4 overflow-hidden shadow-sm">
        <h3 className="text-lg font-semibold text-blue-800 mb-6">Subject and Topic Selection</h3>
        <div className="grid grid-cols-2 gap-6">

          {/* Year group */}
          <div>
            <label className="block text-xs font-bold text-slate-500 mb-2 uppercase tracking-wide">Year group</label>
            <select
              value={year}
              onChange={e => handleYearChange(e.target.value)}
              className="w-full p-3 border border-slate-300 rounded-lg text-base text-gray-900 bg-slate-50 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/10 transition-all"
            >
              {Object.keys(YEAR_LEVELS).map(y => <option key={y}>{y}</option>)}
            </select>
          </div>

          {/* Level — always shown; label changes based on junior/senior */}
          <div>
            <label className="block text-xs font-bold text-slate-500 mb-2 uppercase tracking-wide">
              {isSenior ? "Subject / Course" : "Level"}
            </label>
            <select
              value={level}
              onChange={e => handleLevelChange(e.target.value)}
              className="w-full p-3 border border-slate-300 rounded-lg text-base text-gray-900 bg-slate-50 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/10 transition-all"
            >
              {levels.map(l => <option key={l}>{l}</option>)}
            </select>
          </div>

          {/* Topic */}
          <div>
            <label className="block text-xs font-bold text-slate-500 mb-2 uppercase tracking-wide">Syllabus topic</label>
            <WrapSelect
              value={topic}
              onChange={e => handleTopicChange(e.target.value)}
              options={topics}
            />
          </div>

          {/* Subtopic */}
          <div>
            <label className="block text-xs font-bold text-slate-500 mb-2 uppercase tracking-wide">Subtopic</label>
            <WrapSelect
              value={subtopic}
              onChange={e => setSubtopic(e.target.value)}
              options={subtopics}
            />
          </div>

          {/* Question type */}
          <div>
            <label className="block text-xs font-bold text-slate-500 mb-2 uppercase tracking-wide">Question type</label>
            <select
              value={qType}
              onChange={e => setQType(e.target.value)}
              className="w-full p-3 border border-slate-300 rounded-lg text-base text-gray-900 bg-slate-50 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/10 transition-all"
            >
              <option>Multiple choice</option>
              <option>Short answer</option>
              <option>Show working</option>
            </select>
          </div>
        </div>

        {/* Difficulty buttons */}
        <div className="mt-6">
          <label className="block text-xs font-bold text-slate-500 mb-2 uppercase tracking-wide">Difficulty level</label>
          <div className="grid grid-cols-4 gap-2">
            {DIFFICULTIES.map(d => (
              <button
                key={d}
                onClick={() => setDifficulty(d)}
                className={`py-2 px-1 text-xs rounded-lg border text-center transition-all truncate shadow-sm ${
                  difficulty === d
                    ? "bg-amber-100 border-amber-300 text-amber-900 font-bold ring-2 ring-amber-400/20"
                    : "bg-white border-slate-200 text-slate-500 hover:bg-slate-50 hover:border-slate-300"
                }`}
              >
                {d}
              </button>
            ))}
          </div>
        </div>

        <div className="flex justify-end mt-8">
          <button
            type="button"
            className="px-6 py-3 bg-blue-600 text-white text-sm font-bold rounded-lg hover:bg-blue-700 shadow-sm transition-all flex items-center gap-2"
            onClick={() => setActiveTab("build")}
          >
            Next: Build question <ChevronRight size={16} />
          </button>
        </div>
      </div>
    </div>
  );
}
