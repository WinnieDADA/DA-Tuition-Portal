// ── Single source of truth for all syllabus / curriculum data ────────────────
// Aligned to:
//   * NSW K-10 Mathematics Syllabus (2022) -- Years 7-10
//     Level is "Core" or "Path"; each level has its own topic list.
//   * NSW Stage 6 Mathematics Syllabuses (2024, implementing from 2026)
//     Standard | Standard 1 | Standard 2 | Advanced | Extension 1 | Extension 2
//
// ALL years use the same nested structure: { level: { topic: [subtopics] } }
// Helper functions (getTopics, getSubtopics) work uniformly for all years.

export const DIFFICULTIES = ["Working towards", "Basic", "Consolidating", "Difficult", "Mastered"];

export const YEAR_LEVELS = {
  "Year 7":  ["Core", "Path"],
  "Year 8":  ["Core", "Path"],
  "Year 9":  ["Core", "Path"],
  "Year 10": ["Core", "Path"],
  "Year 11": ["Standard", "Advanced", "Extension 1"],
  "Year 12": ["Standard 1", "Standard 2", "Advanced", "Extension 1", "Extension 2"],
};

export const SYLLABUS_DATA = {

  // ===== YEAR 7 =============================================================
  "Year 7": {
    "Core": {
      "Number and Finance": [
        "Place value and ordering integers",
        "Operations with integers (add, subtract, multiply, divide)",
        "Fractions -- equivalent fractions and simplification",
        "Operations with fractions",
        "Decimals -- place value, ordering, rounding",
        "Percentages -- converting between fractions, decimals and percentages",
        "Order of operations (BODMAS/BIDMAS)",
        "Financial calculations -- discounts, GST and simple budgets",
      ],
      "Algebra and Equations": [
        "Algebraic notation -- pronumerals, terms, expressions",
        "Simplifying expressions -- like terms and the four operations",
        "Substitution into algebraic expressions",
        "Number patterns -- identifying and extending sequences",
        "Writing and solving one-step equations",
      ],
      "Ratios and Rates": [
        "Ratio notation and equivalent ratios",
        "Dividing a quantity in a given ratio",
        "Rates -- identifying and calculating rates",
        "Unit rates and best-buy comparisons",
      ],
      "Linear and Non-Linear Relationships": [
        "The Cartesian plane -- plotting and reading coordinates",
        "Number patterns represented in tables and graphs",
        "Graphing simple linear relationships from tables of values",
        "Recognising linear relationships in context",
      ],
      "Geometrical Properties and Figures": [
        "Points, lines, rays and angles -- naming and classifying",
        "Angle relationships -- complementary, supplementary, vertically opposite",
        "Angles at a point and on a straight line",
        "Properties of triangles -- angle sum and classification",
        "Properties of quadrilaterals -- identifying and classifying",
        "Symmetry -- line and rotational symmetry of 2D shapes",
        "Transformations -- translation, reflection and rotation",
      ],
      "Length, Area and Volume": [
        "Perimeter of polygons and composite shapes",
        "Circumference of a circle",
        "Area of triangles, rectangles and parallelograms",
        "Area of composite shapes",
        "Volume of rectangular prisms",
        "Units of measurement and conversions (length, area, volume)",
      ],
      "Data and Statistics": [
        "Types of data -- categorical and numerical",
        "Data collection methods -- surveys, observation, experiments",
        "Frequency tables and column graphs",
        "Dot plots and stem-and-leaf plots",
        "Measures of centre -- mean, median and mode",
        "Interpreting and comparing statistical displays",
      ],
      "Probability": [
        "Language of probability -- impossible to certain",
        "Sample space and outcomes",
        "Calculating simple probability as a fraction",
        "Complementary events",
        "Experimental vs theoretical probability",
      ],
    },
    "Path": {
      "Further Algebra and Equations": [
        "Index notation and writing numbers as powers",
        "Square numbers and square roots",
        "Cube numbers and cube roots",
        "Order of operations involving powers and roots",
      ],
      "Functions and Graphs": [
        "Extending number patterns into function tables",
        "Interpreting simple rules from graphs",
        "Comparing linear growth from tables and graphs",
      ],
      "Geometrical Figures and Proof": [
        "Congruent figures -- identifying and matching",
        "Similar figures -- scale factors and corresponding sides",
        "Informal reasoning about geometrical properties",
      ],
    },
  },

  // ===== YEAR 8 =============================================================
  "Year 8": {
    "Core": {
      "Number and Finance": [
        "Percentage increase and decrease",
        "Profit, loss and discount",
        "GST and other taxes",
        "Simple interest -- calculating and applying",
        "Wages, salaries and hourly rates",
        "Budgeting and personal finance decisions",
      ],
      "Algebra and Equations": [
        "Expanding brackets using the distributive law",
        "Factorising expressions with a common factor",
        "Solving two-step and multi-step linear equations",
        "Solving equations with pronumerals on both sides",
        "Formulating and solving equations from word problems",
        "Introduction to linear inequalities",
      ],
      "Ratios and Rates": [
        "Equivalent ratios and simplifying ratios",
        "Scale drawings and maps -- reading and constructing",
        "Direct proportion -- tables, equations and graphs",
        "Speed, distance and time",
        "Other rates in context",
      ],
      "Linear and Non-Linear Relationships": [
        "Plotting points and drawing straight-line graphs",
        "Gradient -- rise over run, positive and negative",
        "y-intercept and x-intercept",
        "Equation of a line y = mx + b",
        "Graphing and interpreting linear relationships",
        "Gradient as a rate of change",
      ],
      "Pythagoras and Trigonometry": [
        "Identifying the hypotenuse in right-angled triangles",
        "Finding the hypotenuse given two shorter sides",
        "Finding a shorter side given the hypotenuse",
        "Pythagoras in word problems and diagrams",
        "Pythagorean triads",
      ],
      "Geometrical Properties and Figures": [
        "Angle relationships with parallel lines (co-interior, alternate, corresponding)",
        "Exterior angle of a triangle theorem",
        "Angle sum of polygons",
        "Properties of special quadrilaterals",
        "Congruent triangle proofs using the four conditions",
      ],
      "Length, Area and Volume": [
        "Area of trapeziums and rhombuses",
        "Area and circumference of circles",
        "Area of composite shapes including circles",
        "Surface area of prisms and cylinders",
        "Volume of prisms and cylinders",
        "Units of measurement -- area and volume conversions",
      ],
      "Data and Statistics": [
        "Measures of spread -- range and interquartile range",
        "Outliers -- identifying and discussing effect",
        "Comparing datasets using summary statistics",
        "Statistical graphs -- histograms and frequency polygons",
        "Misleading graphs and critical evaluation",
        "Sampling methods and bias",
      ],
      "Probability": [
        "Relative frequency from experiments",
        "Two-step experiments -- listing outcomes systematically",
        "Tree diagrams for multi-step events",
        "Venn diagrams -- two categories",
        "Addition rule for mutually exclusive events",
      ],
    },
    "Path": {
      "Further Algebra and Equations": [
        "Multiplying terms with the same base",
        "Dividing terms with the same base",
        "Power of a power",
        "Zero index and negative indices",
        "Scientific notation -- writing and calculating",
      ],
      "Functions and Graphs": [
        "Distance between two points on the Cartesian plane",
        "Midpoint of a line segment",
        "Gradient between two points using the formula",
        "Equations of horizontal and vertical lines",
        "Parallel and perpendicular lines from gradients",
      ],
      "Geometrical Figures and Proof": [
        "Congruence conditions for triangles (SSS, SAS, AAS, RHS)",
        "Similarity and scale factor",
        "Enlargements and reductions on the coordinate plane",
        "Using geometrical properties to justify conclusions",
      ],
    },
  },

  // ===== YEAR 9 =============================================================
  "Year 9": {
    "Core": {
      "Number and Finance": [
        "Classification of real numbers (rational, irrational)",
        "Significant figures and rounding in context",
        "Percentage change and repeated percentage change",
        "Financial calculations in multi-step contexts",
      ],
      "Algebra and Equations": [
        "Expanding binomial products (FOIL and perfect squares)",
        "Factorising quadratic trinomials",
        "Difference of two squares",
        "Solving quadratic equations by factorising",
        "Simultaneous equations -- substitution method",
        "Simultaneous equations -- elimination method",
      ],
      "Ratios and Rates": [
        "Direct proportion in tables, graphs and equations",
        "Inverse proportion in simple contexts",
        "Scale factors and similar figures",
        "Rates of change from tables and graphs",
      ],
      "Pythagoras and Trigonometry": [
        "Pythagoras theorem in 2D problems",
        "Pythagoras theorem in 3D problems",
        "Trigonometric ratios -- sin, cos and tan",
        "Finding an unknown side using trig ratios",
        "Finding an unknown angle using inverse trig",
        "Right-angled trigonometry in context",
      ],
      "Linear and Non-Linear Relationships": [
        "Gradient and y-intercept from equations and graphs",
        "Point-gradient form of a line",
        "Parabolas -- sketching y = ax^2 + bx + c",
        "Features of parabolas (vertex, axis of symmetry, intercepts)",
        "Exponential graphs -- growth and decay",
        "Inverse proportion -- hyperbolas",
      ],
      "Length, Area and Volume": [
        "Surface area of pyramids and cones",
        "Volume of pyramids and cones",
        "Surface area and volume of spheres",
        "Composite solids -- surface area and volume",
        "Units and conversions for area and volume",
      ],
      "Geometrical Properties and Figures": [
        "Properties of similar triangles",
        "Angle reasoning in triangles and quadrilaterals",
        "Circle geometry introduction",
        "Geometrical reasoning with diagrams",
      ],
      "Data and Statistics": [
        "Box plots -- constructing and interpreting",
        "Five-number summary (min, Q1, median, Q3, max)",
        "Comparing distributions using box plots",
        "Identifying outliers using IQR",
        "Introduction to standard deviation",
        "Evaluating statistical claims and data representations",
      ],
      "Probability": [
        "Venn diagrams -- two and three overlapping categories",
        "Addition rule P(A or B)",
        "Multi-step experiments and tree diagrams",
        "Dependent and independent events",
        "Introduction to conditional probability",
      ],
    },
    "Path": {
      "Further Algebra and Equations": [
        "Simplifying surds",
        "Operations with surds (add, subtract, multiply, divide)",
        "Rationalising the denominator",
        "Completing the square",
        "Quadratic formula and discriminant",
        "Polynomials -- terminology and notation",
        "Algebraic fractions -- simplifying and operations",
        "Solving equations involving algebraic fractions",
      ],
      "Variation and Rates of Change": [
        "Direct variation -- equations and graphs",
        "Inverse variation -- equations and graphs",
        "Rates of change from tables and graphs",
        "Further applications of rates",
      ],
      "Functions and Graphs": [
        "Further parabolas and non-linear graphs",
        "Exponential graphs -- growth and decay",
        "Inverse proportion -- hyperbolas",
        "Graphical solutions of equations",
      ],
      "Further Trigonometry": [
        "Angles of elevation and depression",
        "Bearings and navigation problems",
        "Three-dimensional right-triangle problems",
      ],
      "Geometrical Figures and Proof": [
        "Similar triangles -- identifying and proving",
        "Scale factor and ratio of areas and volumes",
        "Using similarity to solve problems",
        "Applications of similar figures in real contexts",
        "Formal proof -- structure and language",
        "Proving properties of triangles",
        "Proving properties of quadrilaterals",
        "Proofs involving congruence and similarity",
      ],
    },
  },

  // ===== YEAR 10 ============================================================
  "Year 10": {
    "Core": {
      "Number and Finance": [
        "Financial calculations involving repeated percentage change",
        "Simple and compound interest applications",
        "Depreciation and loan contexts",
        "Comparing financial options",
      ],
      "Algebra and Equations": [
        "Solving quadratics -- factorising, completing the square, quadratic formula",
        "Discriminant and nature of roots",
        "Simultaneous equations -- linear and non-linear",
        "Further algebraic manipulation and simplification",
      ],
      "Ratios and Rates": [
        "Rates in practical contexts",
        "Unit conversion and dimensional reasoning",
        "Direct and inverse variation in applications",
        "Interpreting rates of change",
      ],
      "Linear and Non-Linear Relationships": [
        "Function notation -- domain, range, f(x)",
        "Linear and quadratic functions -- review and extension",
        "Sketching parabolas -- all features",
        "Cubic and quartic functions -- basic shapes",
        "Exponential functions -- growth and decay",
        "Circles -- equations and graphs",
        "Identifying functions vs relations",
      ],
      "Pythagoras and Trigonometry": [
        "Sine rule -- finding sides and angles",
        "Cosine rule -- finding sides and angles",
        "Area of a triangle using half ab sin C",
        "Bearings problems using non-right-angled trig",
        "Three-dimensional trigonometry problems",
      ],
      "Length, Area and Volume": [
        "Arc length and sector area",
        "Volume and surface area of spheres",
        "Composite area and volume problems",
        "Error and percentage error in measurement",
      ],
      "Geometrical Properties and Figures": [
        "Circle geometry properties",
        "Angle reasoning and proof",
        "Similar and congruent triangle applications",
        "Geometric proof in multi-step problems",
      ],
      "Data and Statistics": [
        "Bivariate data -- scatter plots and correlation",
        "Line of best fit -- drawing and equation",
        "Using the line of best fit to predict",
        "Interpreting and critiquing statistical conclusions",
        "Standard deviation -- calculating and interpreting",
      ],
      "Probability": [
        "Probability of combined events",
        "Conditional probability -- formula and applications",
        "Expected value",
        "Applications of probability in real contexts",
      ],
    },
    "Path": {
      "Further Algebra and Equations": [
        "Definition of a logarithm and converting between forms",
        "Laws of logarithms (product, quotient, power)",
        "Solving exponential equations using logarithms",
        "Polynomial notation and operations",
        "Algebraic fractions -- simplifying and operations",
      ],
      "Variation and Rates of Change": [
        "Further direct and inverse variation",
        "Rates of change from graphs and equations",
        "Interpreting average and instantaneous rates informally",
        "Applications of variation in modelling contexts",
      ],
      "Functions and Graphs": [
        "Logarithmic functions and their graphs",
        "Inverse functions -- concept, notation and graphs",
        "Absolute value functions and equations",
        "Hyperbolas -- equation and graph",
        "Piecewise (split) functions",
        "Transformations of functions -- translations and dilations",
      ],
      "Further Trigonometry": [
        "Unit circle -- angles beyond 90 degrees, reference angles",
        "Exact values of trig ratios (30, 45, 60 degrees)",
        "Trigonometric graphs -- sin, cos and tan",
        "General solutions of trigonometric equations",
      ],
      "Geometrical Figures and Proof": [
        "Chord properties -- perpendicular bisector, equal chords",
        "Angle at the centre and angle at the circumference",
        "Angles in the same segment and cyclic quadrilaterals",
        "Tangent properties -- tangent-radius perpendicularity, tangent from external point",
      ],
      "Networks": [
        "Representing networks -- graphs, vertices and edges",
        "Degree and types of graphs",
        "Shortest path -- Dijkstra's algorithm (introduction)",
        "Minimum spanning trees -- Prim's or Kruskal's",
      ],
      "Data Analysis and Statistical Enquiry": [
        "Investigating statistical questions",
        "Using technology to analyse bivariate data",
        "Critiquing sampling and study design",
        "Interpreting statistical claims",
      ],
      "Further Probability": [
        "Conditional probability in multi-step contexts",
        "Tree diagrams for dependent events",
        "Expected value in practical contexts",
        "Using probability to make decisions",
      ],
    },
  },

  // ===== YEAR 11 ============================================================
  "Year 11": {
    "Standard": {
      "Algebra: Formulae and Equations": [
        "Using and interpreting algebraic symbols and notation",
        "Substituting values into formulas",
        "Solving linear equations and inequalities",
        "Changing the subject of a formula",
        "Using formulas in practical contexts",
      ],
      "Algebra: Linear Relationships": [
        "Gradient and y-intercept of a straight line",
        "Equations of lines -- gradient-intercept and point-gradient form",
        "Graphing linear functions",
        "Intersection of lines -- simultaneous equations",
        "Modelling real-life situations with linear functions",
      ],
      "Financial Mathematics: Earning Money": [
        "Wages and salaries -- gross and net pay",
        "Overtime, penalties and allowances",
        "Commission and piecework",
        "Deductions -- tax and superannuation",
        "Budgeting and managing income",
      ],
      "Financial Mathematics: Managing Money": [
        "Simple interest -- formula and applications",
        "Compound interest -- formula and comparison",
        "Budgeting, saving and borrowing decisions",
        "Comparing financial products",
        "Using technology to model money contexts",
      ],
      "Measurement: Applications of Measurement": [
        "Perimeter of polygons and composite shapes",
        "Area of standard shapes (triangles, quadrilaterals, circles)",
        "Area of composite and complex shapes",
        "Volume of prisms and cylinders",
        "Surface area of prisms and cylinders",
        "Errors in measurement -- absolute and relative error",
      ],
      "Measurement: Working with Time": [
        "Time zones and time differences",
        "Converting between 12-hour and 24-hour time",
        "Calculating duration of events",
        "International time and travel problems",
        "Working with timetables and schedules",
      ],
      "Measurement: Scale Drawing": [
        "Reading and interpreting scale drawings",
        "Calculating actual distances from scales",
        "Constructing scale drawings",
        "Plans, maps and cross-sections",
      ],
      "Statistics: Exploring and Describing Data": [
        "Types of data -- categorical and numerical, discrete and continuous",
        "Frequency tables, histograms and cumulative frequency",
        "Measures of centre -- mean, median, mode",
        "Measures of spread -- range and IQR",
        "Box plots -- constructing and interpreting",
        "Identifying outliers and their effect on statistics",
      ],
      "Networks: Networks, Paths and Trees": [
        "Networks -- vertices, edges and paths",
        "Connected networks and shortest paths",
        "Trees and spanning trees",
        "Minimum spanning trees",
        "Network diagrams in practical contexts",
      ],
    },
    "Advanced": {
      "Functions: Working with Functions": [
        "Function notation -- domain, range, f(x)",
        "Identifying functions and relations",
        "Even and odd functions",
        "Polynomial notation -- degree, coefficients, leading term",
        "Operations with polynomials",
        "Quadratic functions -- key features and graphs",
        "Solving quadratic equations and inequalities",
      ],
      "Functions: Graph Transformations": [
        "Translations, reflections and dilations",
        "Combination of transformations",
        "Transformations of common functions",
        "Graphical relationships -- sketching from given information",
        "Domain and range after transformations",
      ],
      "Trigonometric Functions: Trigonometry and Angle Measurement": [
        "Review of right-angled trigonometry",
        "Radians -- definition, conversion and arc length",
        "Unit circle -- angles in all quadrants",
        "Exact trigonometric values (30, 45, 60 degrees)",
        "Sine, cosine and tangent functions -- graphs and features",
        "Amplitude, period and phase shift",
      ],
      "Trigonometric Functions: Identities": [
        "Pythagorean identity sin^2(x) + cos^2(x) = 1",
        "Simplifying trigonometric expressions using identities",
        "Solving trigonometric equations over a given domain",
        "Double angle formulas",
      ],
      "Calculus: Introduction to Differentiation": [
        "The concept of a limit",
        "Gradient of a tangent using first principles",
        "Derivative notation -- f'(x), dy/dx",
        "Differentiating polynomials using the power rule",
        "Differentiating sums and differences",
        "Gradient at a point using the derivative",
      ],
      "Calculus: Early Derivative Skills": [
        "Power rule for polynomial functions",
        "Derivatives of sums, differences and constant multiples",
        "Simple chain rule cases",
        "Simple product rule cases",
        "Simple rates of change using derivatives",
      ],
      "Exponential and Logarithmic Functions": [
        "Exponential functions -- graphs, growth and decay",
        "Euler's number e and the natural exponential",
        "Logarithms -- definition and change-of-base formula",
        "Natural logarithm ln(x)",
        "Logarithmic functions -- graphs and transformations",
        "Solving equations involving exponentials and logarithms",
      ],
      "Statistical Analysis: Probability and Data": [
        "Conditional probability -- definition and formula",
        "Multiplication rule for independent and dependent events",
        "Tree diagrams for multi-step problems",
        "Counting techniques -- permutations and combinations (introduction)",
        "Probability using combinations",
        "Summary statistics and data interpretation",
      ],
    },
    "Extension 1": {
      "Functions: Further Work with Functions": [
        "Absolute value functions -- equations, inequalities and graphs",
        "Reciprocal functions and vertical asymptotes",
        "Graphing using addition of ordinates",
        "Graphical treatment of f(x) and 1/f(x)",
        "Square root of f(x)",
      ],
      "Functions: Inverse Functions": [
        "Concept and definition of an inverse function",
        "Finding the rule and domain of an inverse",
        "Restricting the domain for an inverse to exist",
        "Graphical relationship between f and its inverse",
      ],
      "Functions: Parametric Definitions": [
        "Parametric equations -- definition and notation",
        "Converting between parametric and Cartesian form",
        "Sketching curves defined parametrically",
        "Parabolas in parametric form",
      ],
      "Functions: Polynomials": [
        "Multiple roots and their effect on graphs",
        "Relationships between roots and coefficients",
        "Graphing polynomials by considering sign",
        "Remainder theorem and factor theorem",
        "Polynomial equations -- formation from roots",
      ],
      "Trigonometric Functions: Inverse Trigonometric Functions": [
        "Inverse sine, cosine and tangent -- domain and range",
        "Graphs of arcsin, arccos and arctan",
        "Evaluating inverse trig expressions exactly",
        "Solving equations involving inverse trig functions",
      ],
      "Trigonometric Functions: Further Identities": [
        "Sum and difference formulas (compound angle formulas)",
        "Double angle formulas -- proofs and applications",
        "Half angle formulas",
        "Expressing a.sin(x) + b.cos(x) in the form R.sin(x + a)",
      ],
      "Combinatorics: Permutations and Combinations": [
        "Counting principles -- multiplication and addition rules",
        "Permutations -- arrangements of distinct objects",
        "Combinations -- selections without order",
        "Permutations with restrictions",
        "Combinations with restrictions and distribution problems",
        "Pigeonhole principle",
      ],
      "Combinatorics: Binomial Theorem": [
        "Pascal's triangle -- structure and patterns",
        "Binomial theorem -- expansion of (a + b)^n",
        "Finding specific terms in a binomial expansion",
        "Binomial coefficients and combinatorial identities",
      ],
      "Calculus: Further Differentiation and Applications": [
        "Implicit differentiation",
        "Related rates of change",
        "Geometrical applications -- tangent and normal to a curve",
        "Further curve sketching and graphical analysis",
        "Applications of differentiation to physical problems",
      ],
    },
  },

  // ===== YEAR 12 ============================================================
  "Year 12": {
    "Standard 1": {
      "Financial Mathematics: Investing Money": [
        "Simple and compound interest -- review and comparison",
        "Compound interest formula and applications",
        "Nominal and effective interest rates",
        "Graphing growth of investments over time",
        "Comparing investment options",
      ],
      "Financial Mathematics: Annuities": [
        "Annuities -- definition and terminology",
        "Future value of an annuity (FVA) formula",
        "Present value of an annuity (PVA) formula",
        "Using financial tables or calculators for annuities",
        "Applications -- savings plans and retirement",
      ],
      "Financial Mathematics: Depreciation and Loans": [
        "Straight-line depreciation",
        "Declining balance depreciation",
        "Loan repayments -- flat rate and reducing balance",
        "Comparing loan structures",
        "Using spreadsheets and tables for financial calculations",
      ],
      "Measurement: Non-Right-Angled Trigonometry": [
        "Sine rule -- finding sides and angles",
        "Ambiguous case of the sine rule",
        "Cosine rule -- finding sides and angles",
        "Area of a triangle (half ab sin C)",
        "Applications -- bearings, surveying and navigation",
      ],
      "Measurement: Rates and Ratios": [
        "Rates in practical contexts (speed, fuel, flow)",
        "Unit conversion and dimensional analysis",
        "Scale and ratio in plans and maps",
        "Blood alcohol content and other index formulas",
        "Applications of rates to medicine and science",
      ],
      "Networks: Networks and Paths": [
        "Graphs and networks -- vertices, edges and degree",
        "Directed and undirected graphs",
        "Adjacency matrices",
        "Euler and Hamiltonian paths and circuits",
        "Weighted graphs and total weight",
      ],
      "Networks: Paths and Trees": [
        "Shortest path -- Dijkstra's algorithm",
        "Minimum spanning trees -- Prim's algorithm",
        "Applications of minimum spanning trees",
        "Maximum flow in a network",
        "Cut sets and minimum cut",
      ],
      "Statistics: Bivariate Data Analysis": [
        "Scatterplots -- constructing and interpreting",
        "Correlation -- direction and strength",
        "Pearson's correlation coefficient r",
        "Line of best fit -- equation by least-squares regression",
        "Using the regression line for prediction and interpolation",
        "Residuals and limitations of regression",
      ],
      "Statistics: Relative Frequency and Probability": [
        "Language and notation of probability",
        "Relative frequency from experiments",
        "Probability from sample spaces",
        "Complementary events",
        "Venn diagrams for two categories",
      ],
    },
    "Standard 2": {
      "Financial Mathematics: Investing Money": [
        "Simple and compound interest -- review and comparison",
        "Compound interest formula and applications",
        "Nominal and effective interest rates",
        "Graphing growth of investments over time",
        "Comparing investment options",
      ],
      "Financial Mathematics: Annuities": [
        "Annuities -- definition and terminology",
        "Future value of an annuity (FVA) formula",
        "Present value of an annuity (PVA) formula",
        "Using financial tables or calculators for annuities",
        "Applications -- savings plans and retirement",
      ],
      "Financial Mathematics: Depreciation and Loans": [
        "Straight-line depreciation",
        "Declining balance depreciation",
        "Loan repayments -- flat rate and reducing balance",
        "Comparing loan structures",
        "Using spreadsheets and tables for financial calculations",
      ],
      "Measurement: Non-Right-Angled Trigonometry": [
        "Sine rule -- finding sides and angles",
        "Ambiguous case of the sine rule",
        "Cosine rule -- finding sides and angles",
        "Area of a triangle (half ab sin C)",
        "Applications -- bearings, surveying and navigation",
      ],
      "Measurement: Rates and Ratios": [
        "Rates in practical contexts (speed, fuel, flow)",
        "Unit conversion and dimensional analysis",
        "Scale and ratio in plans and maps",
        "Blood alcohol content and other index formulas",
        "Applications of rates to medicine and science",
      ],
      "Networks: Network Concepts": [
        "Graphs and networks -- vertices, edges and degree",
        "Directed and undirected graphs",
        "Adjacency matrices",
        "Euler and Hamiltonian paths and circuits",
        "Weighted graphs and total weight",
      ],
      "Networks: Paths and Trees": [
        "Shortest path -- Dijkstra's algorithm",
        "Minimum spanning trees -- Prim's algorithm",
        "Applications of minimum spanning trees",
        "Maximum flow in a network",
        "Cut sets and minimum cut",
      ],
      "Networks: Critical Path Analysis": [
        "Activity networks -- forward and backward pass",
        "Earliest start time and latest start time",
        "Float time and critical activities",
        "Critical path and project duration",
        "Scheduling and resource allocation",
      ],
      "Statistics: Bivariate Data Analysis": [
        "Scatterplots -- constructing and interpreting",
        "Correlation -- direction and strength",
        "Pearson's correlation coefficient r",
        "Line of best fit -- equation by least-squares regression",
        "Using the regression line for prediction and interpolation",
        "Residuals and limitations of regression",
      ],
      "Statistics: The Normal Distribution": [
        "Continuous data and the bell curve",
        "Features of the normal distribution (mean, SD, symmetry)",
        "z-scores -- calculating and interpreting",
        "Using z-score tables to find probabilities",
        "Normal distribution in real-world contexts",
        "Identifying data that is approximately normally distributed",
      ],
    },
    "Advanced": {
      "Functions: Further Work with Functions": [
        "Polynomials -- further sketching and analysis",
        "Rational functions and oblique asymptotes",
        "Absolute value functions and inequalities",
        "Solving inequalities using graphical methods",
        "Further analysis of composite functions",
      ],
      "Functions: Graphing Techniques": [
        "Transformations as functions",
        "Graphing 1/f(x) and |f(x)|",
        "Sum and product of functions",
        "Sketching from description and analysis",
        "Graphical solutions of equations",
      ],
      "Trigonometric Functions: Further Equations": [
        "Solving trigonometric equations over extended domains",
        "Using exact values and the unit circle",
        "Equations involving double angles and identities",
        "Graphical interpretation of trigonometric equations",
      ],
      "Calculus: Further Differentiation": [
        "Review of differentiation rules (product, quotient, chain)",
        "Second derivative and concavity",
        "Differentiating exponential and logarithmic functions",
        "Differentiating trigonometric functions -- further",
        "Related rates and applications",
      ],
      "Calculus: Integration": [
        "Anti-differentiation and indefinite integrals",
        "Standard integrals (polynomials, trig, exponential)",
        "Definite integrals and the Fundamental Theorem of Calculus",
        "Area under a curve",
        "Area between two curves",
        "Integration using substitution (simple cases)",
      ],
      "Calculus: Applications of Calculus": [
        "Velocity and acceleration -- kinematics using calculus",
        "Displacement, velocity and acceleration from each other",
        "Rates of change in science and engineering",
        "Optimisation problems -- business and practical",
        "Exponential growth and decay",
      ],
      "Sequences and Series": [
        "Arithmetic sequences -- nth term and sum formula",
        "Geometric sequences -- nth term and sum formula",
        "Limiting sum of an infinite geometric series",
        "Recognising arithmetic and geometric patterns",
      ],
      "Financial Mathematics": [
        "Applications of sequences to financial contexts",
        "Loan repayments and reducing balance loans",
        "Population growth and depreciation models",
        "Annuity-style recurrence relationships",
      ],
      "Statistical Analysis: Continuous Random Variables": [
        "Continuous random variables and probability density functions",
        "Conditions for a valid pdf",
        "Mean and variance using integration",
        "Uniform distribution",
        "Interpreting and calculating probabilities from a pdf",
      ],
    },
    "Extension 1": {
      "Proof: Mathematical Induction": [
        "Principle of mathematical induction -- structure and language",
        "Induction proofs for divisibility",
        "Induction proofs for inequalities",
        "Induction proofs for series and summation formulas",
        "Induction in geometrical and combinatorial settings",
      ],
      "Vectors: Introduction and Operations": [
        "Vectors in 2D -- component form and column vectors",
        "Vector addition, subtraction and scalar multiplication",
        "Magnitude and unit vectors",
        "Dot product -- definition and geometric interpretation",
        "Angle between vectors using the dot product",
        "Projection of one vector onto another",
      ],
      "Vectors: Applications": [
        "Displacement, velocity and force as vectors",
        "Resolving forces into components",
        "Projectile motion -- vector approach",
        "Relative velocity and displacement",
        "Geometric proofs using vectors",
      ],
      "Trigonometric Functions: Inverse Trigonometric Functions": [
        "Inverse sine, cosine and tangent functions",
        "Domains and ranges of inverse trigonometric functions",
        "Graphs of inverse trigonometric functions",
        "Calculus involving inverse trigonometric functions",
      ],
      "Trigonometric Functions: Further Equations and Techniques": [
        "Product-to-sum and sum-to-product formulas",
        "t-formula (Weierstrass substitution): t = tan(x/2)",
        "Solving equations using the t-substitution",
        "Further equation-solving strategies",
      ],
      "Calculus: Integration Techniques": [
        "Integration by substitution",
        "Integrals involving trig identities",
        "Integrals of the form f'(x)/f(x)",
        "Integrals involving exponential and trigonometric forms",
        "Standard integrals from the reference sheet",
      ],
      "Calculus: Further Applications of Calculus": [
        "Introduction to differential equations",
        "Slope fields -- interpreting and matching differential equations",
        "Solving dy/dx = f(x) by direct integration",
        "Separable differential equations",
        "Modelling exponential growth and decay",
        "Further rates of change problems",
      ],
      "Statistical Analysis: Binomial Distribution": [
        "Binomial random variable -- conditions and parameters",
        "Binomial probability formula",
        "Mean and variance of the binomial distribution",
        "Normal approximation to the binomial",
        "Sample proportions -- distribution and properties",
        "Confidence intervals for proportions",
      ],
    },
    "Extension 2": {
      "Proof: The Nature of Proof": [
        "Algebraic inequalities -- AM-GM inequality",
        "Proof using the definition of absolute value",
        "Proof by contradiction -- examples and technique",
        "Proof by contrapositive",
        "Errors in proofs -- identifying and correcting",
      ],
      "Vectors: Three-Dimensional Vectors": [
        "Vectors in 3D -- component form, magnitude and direction cosines",
        "Vector operations in 3D -- dot product",
        "Cross product -- definition and geometric meaning",
        "Lines in 3D -- vector equation of a line",
        "Planes in 3D -- scalar and vector equations",
        "Shortest distance from a point to a line or plane",
      ],
      "Complex Numbers: Introduction to Complex Numbers": [
        "Definition of i and complex numbers in Cartesian form",
        "Operations -- addition, subtraction, multiplication, division",
        "Complex conjugates and their properties",
        "Solving quadratic equations with complex roots",
        "Solving polynomial equations over the complex numbers",
      ],
      "Complex Numbers: Geometric Representation": [
        "The Argand diagram -- plotting complex numbers",
        "Modulus and argument of a complex number",
        "Polar (modulus-argument) form",
        "Exponential form",
        "Geometrical effects of multiplication and division",
        "Loci in the complex plane -- lines, circles, rays",
      ],
      "Complex Numbers: De Moivre's Theorem and Powers": [
        "De Moivre's theorem -- statement and proof by induction",
        "Powers of complex numbers using De Moivre",
        "Roots of unity -- finding and plotting",
        "nth roots of complex numbers",
        "Deriving trigonometric identities using De Moivre",
      ],
      "Calculus: Further Integration": [
        "Integration by parts -- formula and applications",
        "Reduction formulas -- deriving and using",
        "Partial fractions -- linear, repeated and quadratic factors",
        "Integration using partial fractions",
        "Trigonometric substitutions for integration",
        "Volumes and geometric applications of integration",
      ],
      "Mechanics": [
        "Resisted horizontal motion -- equations and solutions",
        "Resisted vertical motion -- equations and solutions",
        "Motion under gravity with air resistance",
        "Simple harmonic motion -- definition and equations",
        "Amplitude, period and phase of SHM",
        "SHM from differential equations",
      ],
    },
  },
};

// ── Helper functions ─────────────────────────────────────────────────────────

export const SYLLABUS_TOPIC_META = {
  "Year 7|Core|Number and Finance": {
    aliases: ["Whole numbers", "Integers", "Fractions", "Decimals", "Percentages", "Money"],
  },
  "Year 7|Core|Algebra and Equations": {
    aliases: ["Algebra basics", "Pronumerals", "Substitution", "One-step equations"],
  },
  "Year 7|Core|Linear and Non-Linear Relationships": {
    aliases: ["Coordinate plane", "Number patterns", "Tables and graphs"],
  },
  "Year 8|Core|Pythagoras and Trigonometry": {
    aliases: ["Pythagoras", "Right-angled triangles", "Hypotenuse"],
  },
  "Year 9|Core|Pythagoras and Trigonometry": {
    aliases: ["SOHCAHTOA", "Right-triangle trig", "Trigonometric ratios"],
  },
  "Year 9|Path|Further Algebra and Equations": {
    aliases: ["Surds", "Quadratic formula", "Algebraic fractions"],
  },
  "Year 9|Path|Further Trigonometry": {
    aliases: ["Bearings", "Angles of elevation", "Angles of depression", "3D trig"],
  },
  "Year 10|Core|Linear and Non-Linear Relationships": {
    aliases: ["Functions", "Parabolas", "Exponentials", "Circle graphs"],
  },
  "Year 10|Path|Further Algebra and Equations": {
    aliases: ["Logarithms", "Index laws", "Polynomial operations", "Algebraic fractions"],
  },
  "Year 10|Path|Functions and Graphs": {
    aliases: ["Inverse functions", "Absolute value", "Hyperbolas", "Piecewise functions"],
  },
  "Year 10|Path|Geometrical Figures and Proof": {
    aliases: ["Circle geometry", "Chord properties", "Tangents", "Cyclic quadrilaterals"],
  },
  "Year 11|Advanced|Calculus: Early Derivative Skills": {
    aliases: ["Calculating with derivatives", "Power rule", "Simple chain rule", "Simple rates"],
  },
  "Year 11|Extension 1|Functions: Polynomials": {
    aliases: ["Polynomial extension", "Remainder theorem", "Factor theorem", "Roots and coefficients"],
  },
  "Year 12|Advanced|Calculus: Applications of Calculus": {
    aliases: ["Optimisation", "Kinematics", "Growth and decay", "Rates of change"],
  },
  "Year 12|Extension 1|Vectors: Applications": {
    aliases: ["Projectile motion", "Relative velocity", "Vector proofs", "Forces as vectors"],
  },
  "Year 12|Extension 1|Calculus: Further Applications of Calculus": {
    aliases: ["Differential equations", "Separable equations", "Growth and decay", "Further rates"],
  },
  "Year 12|Extension 2|Calculus: Further Integration": {
    aliases: ["Integration by parts", "Partial fractions", "Reduction formulae", "Volumes of revolution"],
  },
  "Year 12|Extension 2|Mechanics": {
    aliases: ["Resisted motion", "Simple harmonic motion", "SHM", "Motion with resistance"],
  },
};

const LEVEL_ALIASES = {
  "Year 12": {
    Standard: ["Standard 1", "Standard 2"],
    "Standard 1": ["Standard 1"],
    "Standard 2": ["Standard 2"],
  },
};

function resolveLevels(year, level) {
  const levels = YEAR_LEVELS[year] || [];
  if (!level) return levels;
  if (SYLLABUS_DATA[year]?.[level]) return [level];
  const aliases = LEVEL_ALIASES[year]?.[level];
  if (aliases) return aliases.filter(l => SYLLABUS_DATA[year]?.[l]);
  return [];
}

/** True for Years 11-12 where the level label is a "course" (Standard/Advanced/Ext).
 *  Used only for UI labelling -- ALL years now use the same nested data structure. */
export function isSeniorYear(year) {
  return year === "Year 11" || year === "Year 12";
}

/** Returns the list of level labels for a given year */
export function getLevels(year) {
  return YEAR_LEVELS[year] || [];
}

/** Returns topic names for a year + level combination.
 *  Works uniformly for all years -- no special-casing needed. */
export function getTopics(year, level) {
  const topics = new Set();
  for (const resolvedLevel of resolveLevels(year, level)) {
    Object.keys(SYLLABUS_DATA[year]?.[resolvedLevel] || {}).forEach(t => topics.add(t));
  }
  return [...topics];
}

/** Returns subtopic array for a year + level + topic combination */
export function getSubtopics(year, level, topic) {
  const subtopics = new Set();
  for (const resolvedLevel of resolveLevels(year, level)) {
    (SYLLABUS_DATA[year]?.[resolvedLevel]?.[topic] || []).forEach(s => subtopics.add(s));
  }
  return [...subtopics];
}

/** Returns ALL subtopics for a year across all levels (useful for exam topic pickers). */
export function getAllSubtopicsForYear(year) {
  const all = new Set();
  for (const level of (YEAR_LEVELS[year] || [])) {
    for (const topic of getTopics(year, level)) {
      for (const sub of getSubtopics(year, level, topic)) {
        all.add(sub);
      }
    }
  }
  return [...all].sort();
}

/** Returns all subtopics for a specific year + level (all topics combined).
 *  Falls back to getAllSubtopicsForYear if level is empty/null. */
export function getSubtopicsForLevel(year, level) {
  const levels = resolveLevels(year, level);
  if (!levels.length) return getAllSubtopicsForYear(year);
  const all = new Set();
  for (const resolvedLevel of levels) {
    for (const topic of getTopics(year, resolvedLevel)) {
      for (const sub of getSubtopics(year, resolvedLevel, topic)) {
        all.add(sub);
      }
    }
  }
  return [...all].sort();
}

/** Returns a safe default level for a given year */
export function getDefaultLevel(year) {
  return getLevels(year)[0] || "";
}

/** Returns the first topic for a year + level (used when resetting) */
export function getDefaultTopic(year, level) {
  const topics = getTopics(year, level);
  return topics[0] || "";
}

/** Returns the first subtopic for a year + level + topic */
export function getDefaultSubtopic(year, level, topic) {
  const subs = getSubtopics(year, level, topic);
  return subs[0] || "";
}

/** Returns a coverage checklist map: { area: [topic, topic] } for one year/course. */
export function getSyllabusCoverageMap(year, level) {
  const grouped = {};
  for (const topic of getTopics(year, level)) {
    const [area] = topic.includes(":")
      ? topic.split(":").map(part => part.trim())
      : [topic];
    if (!grouped[area]) grouped[area] = [];
    grouped[area].push(topic);
  }
  return grouped;
}

/** Returns the syllabus dot-point-style subtopics for a topic selection. */
export function getSyllabusDotPoints(year, level, topic) {
  return getSubtopics(year, level, topic);
}

export function getSyllabusTopicMeta(year, level, topic) {
  for (const resolvedLevel of resolveLevels(year, level)) {
    const meta = SYLLABUS_TOPIC_META[`${year}|${resolvedLevel}|${topic}`];
    if (meta) return { level: resolvedLevel, aliases: meta.aliases || [] };
  }
  return { level, aliases: [] };
}
