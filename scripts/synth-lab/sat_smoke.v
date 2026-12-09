// Formal twin-proof smoke: a 4-instruction mini "core" is overkill for now;
// prove a simple datapath: acc accumulates memory[addr] reads via readmemh.
module mini (
  input wire clk,
  input wire rst,
  output reg [31:0] acc,
  output reg [1:0]  step,
  output reg done
);
  reg [31:0] mem [0:3];
  initial begin
    $readmemh("prog.hex", mem);
    acc = 32'd0; step = 2'd0; done = 1'b0;
  end
  always @(posedge clk) begin
    if (rst) begin
      acc <= 32'd0; step <= 2'd0; done <= 1'b0;
    end else begin
      case (step)
        2'd0: begin acc <= acc + mem[0]; step <= 2'd1; end
        2'd1: begin acc <= acc + mem[1]; step <= 2'd2; end
        2'd2: begin acc <= acc + mem[2]; step <= 2'd3; end
        2'd3: begin done <= 1'b1; end
      endcase
    end
    // The formal contract: when done, acc must equal 6 (1+2+3)
    if (!rst && done) begin
      assert (acc == 32'd6);
    end
  end
endmodule
