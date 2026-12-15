// Drive the installed HEC-RAS through its COM controller: open a project, compute plans,
// write each profile table as <project dir>\ref\pNN.csv (tab separated, HEC-RAS column names, all sections × profiles).
//   RasRun.exe <project.prj> [planExt ...]        (environment RAS_PROGID overrides RAS702.HECRASController)
// Run one plan per process: computing two plans in one session, the Output_* calls returned the first plan's results
// for the second (HEC-RAS 7.0.2, before Output_Initialize was added). tools/hecras/run-hecras.ps1 runs one plan per call.
// Build: C:\Windows\Microsoft.NET\Framework\v4.0.30319\csc.exe /platform:x86 /out:RasRun.exe RasRun.cs
// Late-bound calls with every argument by reference: the controller's VB arrays start at index 1,
// which typed C# arrays cannot hold, so they come back as System.Array.
using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Reflection;
using System.Text;

class RasRun {
  static object rc; static Type T;
  static object Call(string name, object[] a) {
    var mods = new ParameterModifier(Math.Max(1, a.Length));
    for (int i = 0; i < a.Length; i++) mods[i] = true;
    try { return T.InvokeMember(name, BindingFlags.InvokeMethod, null, rc, a, a.Length > 0 ? new[] { mods } : null, null, null); } catch (Exception e) { throw new Exception(name + ": " + (e.InnerException ?? e).Message); }
  }
  static Array S1() { return Array.CreateInstance(typeof(string), new[] { 1 }, new[] { 1 }); }
  static List<string> Strs(object arr) {
    var l = new List<string>(); var A = arr as Array; if (A == null) return l;
    for (int i = A.GetLowerBound(0); i <= A.GetUpperBound(0); i++) l.Add((A.GetValue(i) as string) ?? "");
    return l;
  }

  static int Main(string[] args) {
    string prj = Path.GetFullPath(args[0]);
    var want = new HashSet<string>();
    for (int i = 1; i < args.Length; i++) want.Add(args[i].ToLower());
    T = Type.GetTypeFromProgID(Environment.GetEnvironmentVariable("RAS_PROGID") ?? "RAS702.HECRASController");
    if (T == null) { Console.Error.WriteLine("HEC-RAS controller not registered"); return 1; }
    rc = Activator.CreateInstance(T);
    try {
      Call("Project_Open", new object[] { prj });
      Console.WriteLine("opened " + Call("CurrentProjectTitle", new object[0]));
      var a = new object[] { 0, S1(), true };
      Call("Plan_Names", a);
      string refDir = Path.Combine(Path.GetDirectoryName(prj), "ref");
      Directory.CreateDirectory(refDir);
      foreach (string name in Strs(a[1])) {
        if (name == "") continue;
        string file = (string)Call("Plan_GetFilename", new object[] { name });
        string ext = Path.GetExtension(file).TrimStart('.').ToLower();
        if (want.Count > 0 && !want.Contains(ext)) continue;
        Console.WriteLine("plan " + ext + " '" + name + "'");
        Call("Plan_SetCurrent", new object[] { name });
        var c = new object[] { 0, S1(), true };
        bool ok = (bool)Call("Compute_CurrentPlan", c);
        Console.WriteLine("  compute " + (ok ? "ok" : "FAILED"));
        foreach (string m in Strs(c[1])) if (m != "") Console.WriteLine("    " + m);
        if (!ok) continue;
        Call("Output_Initialize", new object[0]);
        File.WriteAllText(Path.Combine(refDir, ext + ".csv"), Table(Vars, false), new UTF8Encoding(false));
        if (StructVars.Length > 0) File.WriteAllText(Path.Combine(refDir, ext + ".struct.csv"), Table(StructVars, true), new UTF8Encoding(false));
        Console.WriteLine("  wrote ref\\" + ext + ".csv");
      }
    } catch (Exception e) {
      Console.Error.WriteLine("error: " + (e.InnerException ?? e));
      return 1;
    } finally {
      try { Call("QuitRas", new object[0]); } catch { }
    }
    return 0;
  }

  // RAS_EXTRA_VARS adds output variables, separated by semicolons (for example "W.P. Total;Conv. Total;Crit Num")
  static readonly string[] Extra = (Environment.GetEnvironmentVariable("RAS_EXTRA_VARS") ?? "").Split(new[] { ';' }, StringSplitOptions.RemoveEmptyEntries);
  static readonly string[] Vars = Join(new[] { "Q Total", "Min Ch El", "W.S. Elev", "Crit W.S.", "E.G. Elev", "E.G. Slope", "Vel Chnl", "Flow Area", "Top Width", "Froude # Chl", "Q Left", "Q Channel", "Q Right" }, Extra);
  static string[] Join(string[] a, string[] b) { var l = new List<string>(a); l.AddRange(b); return l.ToArray(); }

  // RAS_STRUCT_VARS (same form) writes a second table, pNN.struct.csv, for the bridges, culverts and inline structures
  static readonly string[] StructVars = (Environment.GetEnvironmentVariable("RAS_STRUCT_VARS") ?? "").Split(new[] { ';' }, StringSplitOptions.RemoveEmptyEntries);

  // RAS_STRUCT_SIDES: "0" (default), or "1,2" for bridges; an index or a variable the structure does not have stops HEC-RAS with a message box
  static readonly int[] Sides = Array.ConvertAll((Environment.GetEnvironmentVariable("RAS_STRUCT_SIDES") ?? "0").Split(','), int.Parse);

  static string Table(string[] Vars, bool structures) {
    var sb = new StringBuilder();
    sb.Append("River\tReach\tRiver Sta\tProfile\t" + (structures ? "Side\t" : "") + string.Join("\t", Vars) + "\n");
    var va = new object[] { 0, S1(), S1() }; Call("Output_Variables", va);
    var vn = va[1] as Array; var ids = new int[Vars.Length];
    for (int v = 0; v < Vars.Length; v++) {
      ids[v] = -1;
      for (int i = vn.GetLowerBound(0); i <= vn.GetUpperBound(0); i++) if (((vn.GetValue(i) as string) ?? "").Trim() == Vars[v]) { ids[v] = i; break; }
      if (ids[v] < 0) throw new Exception("no output variable " + Vars[v]);
    }
    var pa = new object[] { 0, S1() }; Call("Output_GetProfiles", pa); var profs = Strs(pa[1]);
    var ra = new object[] { 0, S1() }; Call("Output_GetRivers", ra); var rivs = Strs(ra[1]);
    for (int r = 1; r <= rivs.Count; r++) {
      var ca = new object[] { r, 0, S1() }; Call("Output_GetReaches", ca); var rchs = Strs(ca[2]);
      for (int c = 1; c <= rchs.Count; c++) {
        var na = new object[] { r, c, 0, S1(), S1() }; Call("Output_GetNodes", na);
        var rs = Strs(na[3]); var types = Strs(na[4]);
        for (int n = 1; n <= rs.Count; n++) {
          if ((types[n - 1].Trim() != "") != structures) continue; // bridges, culverts, inline structures
          // inline structures and culverts have one result (0), bridges one upstream (1) and one downstream (2) inside them
          foreach (int side in structures ? Sides : new[] { 0 }) for (int p = 1; p <= profs.Count; p++) {
            sb.Append(rivs[r - 1].Trim()).Append('\t').Append(rchs[c - 1].Trim()).Append('\t').Append(rs[n - 1].Trim()).Append('\t').Append(profs[p - 1].Trim());
            if (structures) sb.Append('\t').Append(side);
            for (int v = 0; v < Vars.Length; v++) {
              float val = Convert.ToSingle(Call("Output_NodeOutput", new object[] { r, c, n, side, p, ids[v] }));
              sb.Append('\t').Append(val.ToString("R", CultureInfo.InvariantCulture));
            }
            sb.Append('\n');
          }
        }
      }
    }
    return sb.ToString();
  }
}



